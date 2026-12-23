// The office in 3D (the 2.5D / 3D switch at the bottom left). office.js fetches this file, and three.js, only when you
// switch to 3D: the 2.5D office never loads or runs any of it.
//
// Nothing is modelled twice: every floor, wall, piece of furniture and person is the very same 2.5D drawing, set into a
// 3D scene.
// - The floor of every level, the steps between levels, the outer walls and the building below are real surfaces with
//   the 2.5D floor picture projected onto them (each point takes the pixel the 2.5D view shows there).
// - Glass partitions and round walls are upright planes, the LED halo a flat ring, each with its own 2.5D drawing.
// - Furniture, people, cups ... stand on the floor as upright cards that turn to face you, drawn back to front in the
//   same order as the 2.5D view, so what covers what is never different from 2.5D.
// The 2.5D view is exactly an orthographic camera looking down at 30 degrees: the scene starts there, looking like the
// 2.5D picture, then the camera comes down. Leaving 3D flies back up to that angle before the 2.5D view takes over.
//
// Cost: the floor picture and an atlas of the furniture are made once, a few ms per frame so the office never stalls;
// a frame is about one draw call per run of furniture between two people, and nothing is drawn while nothing changes.
// Everything is thrown away (GPU memory too) when you leave 3D.
import * as THREE from '/vendor/three.module.min.js';

const TEX_K = { smooth: 1.75, balanced: 1.4, saver: 1 };   // texture px per 2.5D px (people get 1.3x that)
const ISO_ELEV = 30, ISO_YAW = 45, ISO_FOV = 1.2;           // the 2.5D view, as a near-orthographic camera
const DOWN = { elev: 23, fov: 38 };                         // where the camera comes down to
const SLICE_MS = 7;                                         // building work per frame while the scene is made
const ENTER_S = 1.25, LEAVE_S = 0.8, FADE_MS = 240;
const GUT = 2;                                              // gutter around each atlas slot (px)
const ease = (t) => t * t * (3 - 2 * t);
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rad = (d) => (d * Math.PI) / 180;
const CAM_KEY = 'ao.view3d.cam';
// upright things that read best as a picture facing you: plants, trees, chairs, lamps, statues ... (people too)
const CARD_TYPES = new Set(['chair', 'plant', 'stool', 'cafestool', 'beanbag', 'lamp', 'pendant', 'bigtree', 'atree', 'cypress', 'olive', 'bougain', 'vplant', 'vpot', 'vlamp', 'vparasol', 'statue', 'column', 'colossus', 'amphora', 'brazier', 'xmastree', 'balloons', 'redlantern', 'mandarin', 'oong', 'pumpkin', 'krathong', 'hologlobe', 'gtube', 'trash', 'lantern', 'vmail', 'pod', 'sign',
  // buildings (the village hall, shops, houses): a facade reads right as one picture, not as a box with its front on the roof
  'vcompany', 'vportico', 'vhouse', 'vshop']);
const FLAT_TYPES = new Set(['pond']);   // water lying on the floor
// boards and screens on legs or a stand: one upright plane along their long side, whatever their feet look like
const BOARD_TYPES = new Set(['whiteboard', 'kanban', 'newsboard', 'menuboard', 'costboard', 'aiboard', 'wallcal', 'screen', 'tv', 'lightpanel', 'cuerack', 'hometv']);
const APRON = 0.24;                       // the floor strip in front of a piece, for its shadow (inside the 2.5D rect's margin)
// A piece of furniture's real shape, from the boxes and cylinders it was drawn with (office.js records them):
// - thin and tall (a board on legs, a screen): one upright plane along its long side;
// - else a block up to its main surface (the largest top: a desk's top, a sofa's seat, a cabinet's top) and, where
//   something stands higher (monitors, a backrest, a hood), upright panels along its two back edges up to that height.
function solidOf(rec, type) {
  if (!rec || !rec.length) return null;
  let X0 = Infinity, Y0 = Infinity, X1 = -Infinity, Y1 = -Infinity, H = 0, main = null;
  for (const b of rec) {
    const [x, y, z, w, d, h] = b;
    if (w <= 0 || d <= 0) continue;
    X0 = Math.min(X0, x); Y0 = Math.min(Y0, y); X1 = Math.max(X1, x + w); Y1 = Math.max(Y1, y + d); H = Math.max(H, z + h);
    if (!main || w * d > main[3] * main[4] + 1e-6 || (Math.abs(w * d - main[3] * main[4]) < 1e-6 && z + h > main[2] + main[5])) main = b;
  }
  if (!main || (X1 - X0) * (Y1 - Y0) < 0.05 || H < 0.05) return null;
  const wx = X1 - X0, wy = Y1 - Y0;
  if ((BOARD_TYPES.has(type) || Math.min(wx, wy) < 0.36) && H > 0.3) return { X0, Y0, X1, Y1, H, board: wx >= wy ? 'x' : 'y', mid: wx >= wy ? (Y0 + Y1) / 2 : (X0 + X1) / 2 };
  return { X0, Y0, X1, Y1, H, hs: Math.min(H, main[2] + main[5]) };
}
// Upright things (CARD_TYPES) drawn partly with boxes and cylinders:
// - chairs and stools: every box of them real (seat, backrest, armrests) over a floor strip that takes the legs;
// - the rest: the base that stacks up from the floor real (a pot, a planter, a plinth, the globe's drum), and only what
//   stands on it (leaves, a statue, the globe) a card facing you, its picture cut where the base ends.
const PARTS_TYPES = new Set(['chair', 'stool', 'cafestool']);
// buildings in the village stay one picture: their boxes as real faces stretched the facades over walls and roofs
const BUILDING_TYPES = new Set(['vcompany', 'vportico', 'vhouse', 'vshop']);
function cardFormOf(rec, type) {
  if (BUILDING_TYPES.has(type)) return null;
  const prims = (rec || []).filter((b) => b[3] > 0 && b[4] > 0 && b[5] > 0.005);
  if (!prims.length) return null;
  if (PARTS_TYPES.has(type)) return { parts: prims };
  let top = 0.03;
  const ped = new Set();
  for (const b of prims.slice().sort((a, b2) => a[2] - b2[2])) if (b[2] <= top + 0.03) { ped.add(b); top = Math.max(top, b[2] + b[5]); }
  if (!ped.size) return null;
  const wide = [...ped].reduce((a, b) => (b[3] * b[4] > a[3] * a[4] ? b : a));
  // the top piece of the base: what stands on it starts at its far edge (the far rim of a planter, the back corner of a
  // plinth). Cut at the middle of the top, the far half of the rim stayed in the upright picture and floated, tilted
  const tp = [...ped].reduce((a, b) => (b[2] + b[5] > a[2] + a[5] + 1e-6 || (Math.abs(b[2] + b[5] - (a[2] + a[5])) < 1e-6 && b[3] * b[4] > a[3] * a[4]) ? b : a));
  const back = tp[6] === 1 ? { cx: tp[0] + tp[3] / 2, cy: tp[1] + tp[4] / 2, r: tp[3] / 2 } : { cx: tp[0], cy: tp[1], r: 0 };
  return { ped: prims.filter((b) => ped.has(b)), top, cx: wide[0] + wide[3] / 2, cy: wide[1] + wide[4] / 2, back };
}
// the visible faces of one recorded box ([x, y, z, w, d, h, 0]) or cylinder ([.., 1], its bounding box), on level el
function primQuads(b, el) {
  const [x, y, z0, w, d, h, kind] = b, z = z0 + el, t = z + h;
  if (kind !== 1) return [
    [[x, y + d, t], [x + w, y + d, t], [x + w, y + d, z], [x, y + d, z]],
    [[x + w, y + d, t], [x + w, y, t], [x + w, y, z], [x + w, y + d, z]],
    [[x, y, t], [x + w, y, t], [x + w, y + d, t], [x, y + d, t]],
  ];
  const cx = x + w / 2, cy = y + d / 2, r = w / 2, N = 16, pt = (i, zz) => { const a = (i / N) * Math.PI * 2; return [cx + r * Math.cos(a), cy + r * Math.sin(a), zz]; };
  const sides = [];
  for (let i = 0; i < N; i++) {
    const f = Math.cos(((i + 0.5) / N) * Math.PI * 2 - Math.PI / 4);   // how much it faces the 2.5D camera
    if (f > -0.65) sides.push([f, [pt(i, t), pt(i + 1, t), pt(i + 1, z), pt(i, z)]]);
  }
  sides.sort((p, q) => p[0] - q[0]);   // the far side first
  const q = sides.map((s) => s[1]), c = [cx, cy, t];
  for (let i = 0; i < N; i += 2) q.push([c, pt(i, t), pt(i + 1, t), pt(i + 2, t)]);
  return q;
}
// its quads (for one tile-wide slice [sx0, sx1) of a long piece, or all of it), back to front, on level el.
// need(x, y) = the height a panel standing at (x, y) must reach to hold the top of the piece's 2.5D picture: parts drawn
// with plain lines rather than boxes (a news board's face) would otherwise have nowhere to go
function quadsOf(s, el, sx0 = -Infinity, sx1 = Infinity, need = null) {
  if (s.parts) {
    let X0 = Infinity, Y0 = Infinity, X1 = -Infinity, Y1 = -Infinity;
    for (const [x, y, , w, d] of s.parts) { X0 = Math.min(X0, x); Y0 = Math.min(Y0, y); X1 = Math.max(X1, x + w); Y1 = Math.max(Y1, y + d); }
    const m = 0.18, f = el + 0.004;
    return [[[X0 - m, Y0 - m, f], [X1 + m, Y0 - m, f], [X1 + m, Y1 + m, f], [X0 - m, Y1 + m, f]], ...s.parts.flatMap((b) => primQuads(b, el))];
  }
  if (s.ped) return s.ped.flatMap((b) => primQuads(b, el));
  const xa = Math.max(s.X0, sx0), xb = Math.min(s.X1, sx1), last = xb >= s.X1 - 1e-6, first = xa <= s.X0 + 1e-6;
  if (xb <= xa) return [];
  const q = [], e = el, f = el + 0.004;
  const reach = (x, y) => { const n = need ? need(x, y) : 0; return n > s.H + 0.15 ? Math.min(n, s.H + 6) : s.H; };
  if (s.board) {
    if (s.board === 'x') { const H = e + reach(s.X1, s.mid); q.push([[xa, s.mid, H], [xb, s.mid, H], [xb, s.mid, e], [xa, s.mid, e]]); }
    else if (first) { const H = e + reach(s.mid, s.Y1); q.push([[s.mid, s.Y0, H], [s.mid, s.Y1, H], [s.mid, s.Y1, e], [s.mid, s.Y0, e]]); }
    return q;
  }
  const xr = last ? xb + APRON : xb;
  q.push([[xa, s.Y1, f], [xr, s.Y1, f], [xr, s.Y1 + APRON, f], [xa, s.Y1 + APRON, f]]);
  if (last) q.push([[xb, s.Y0, f], [xb + APRON, s.Y0, f], [xb + APRON, s.Y1, f], [xb, s.Y1, f]]);
  // the back panels' top: each corner exactly at the top edge of the 2.5D picture (a slanted edge). One flat height made
  // a corner stick out past the picture, and the picture was squeezed into it (sheared boards and screens)
  const hs = e + s.hs, top = (x, y) => e + (need ? Math.max(s.hs + 0.05, Math.min(need(x, y), s.H + 6)) : s.H);
  if (top(xb, s.Y0) > hs + 0.05) q.push([[xa, s.Y0, top(xa, s.Y0)], [xb, s.Y0, top(xb, s.Y0)], [xb, s.Y0, hs], [xa, s.Y0, hs]]);
  if (first && top(s.X0, s.Y1) > hs + 0.05) q.push([[s.X0, s.Y0, top(s.X0, s.Y0)], [s.X0, s.Y1, top(s.X0, s.Y1)], [s.X0, s.Y1, hs], [s.X0, s.Y0, hs]]);
  q.push([[xa, s.Y1, hs], [xb, s.Y1, hs], [xb, s.Y1, e], [xa, s.Y1, e]]);
  if (last) q.push([[xb, s.Y1, hs], [xb, s.Y0, hs], [xb, s.Y0, e], [xb, s.Y1, e]]);
  q.push([[xa, s.Y0, hs], [xb, s.Y0, hs], [xb, s.Y1, hs], [xa, s.Y1, hs]]);
  return q;
}

export function createView3D(O, K) {
  const { HX, HY, ZU, P } = K;
  const UPX = HX * Math.SQRT2;                       // 2.5D px per tile across the view
  const ZK = ZU / (UPX * Math.cos(rad(ISO_ELEV)));    // one height unit, in tiles
  // a 2.5D px -> the point (tiles) at height z that the 2.5D view shows there
  const inv = (px, py, z) => { const d = px / HX, s = (py + z * ZU) / HY; return [(s + d) / 2, (s - d) / 2]; };
  const formFromRec = (rec, type, finish) => {
    // Leaves overlap the pot rim. Splitting them cuts across the foliage
    // when seen from a low angle.
    if (finish === 'warm' && type === 'plant') return null;
    return CARD_TYPES.has(type) ? cardFormOf(rec, type) : solidOf(rec, type);
  };
  // how high a panel at (x, y) on level el must reach for the top of a 2.5D rect
  const needOf = (rect, el) => (x, y) => ((x + y) * HY - rect.y) / ZU - el;

  let renderer = null, cv = null, scene = null, camera = null, root = null;
  let built = null;            // the scene on screen
  let job = null;              // a scene being made, a slice per frame
  const dyns = new Map();      // people, cups, animated furniture: id -> { cv, tex, mesh, ... }
  let m = 0, mFrom = 0, mGoal = 0, mT0 = 0, mDur = 1;   // 0 = the 2.5D angle, 1 = down in 3D
  let user = { yaw: 0, elev: DOWN.elev };
  try { const s = JSON.parse(localStorage.getItem(CAM_KEY) || 'null'); if (s) user = { yaw: clamp(+s.yaw || 0, -40, 40), elev: clamp(+s.elev || DOWN.elev, 10, 50) }; } catch { /* default angle */ }
  let sliceT0 = 0, want = false, instantIn = false, starting = false, fadeUntil = 0, frameNo = 0, lastSig = '', tintSig = '', orbit = null, pickCache = null;
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), tmp = new THREE.Vector3();
  const cam = { yaw: ISO_YAW, x: 0, y: 0 };
  // the low camera while you walk: it comes down closer to you and follows you, and goes back up a moment after you stop
  const FOLLOW_KEY = 'ao.view3d.follow', FOLLOW_DROP = 12, FOLLOW_NEAR = 0.38;
  let followOn = true;
  try { followOn = localStorage.getItem(FOLLOW_KEY) !== '0'; } catch { /* on */ }
  let follow = 0, followT = 0, lastWalk = -1e9;
  function stepFollow(now) {
    const p = O.player, dt = Math.min(0.1, (now - (followT || now)) / 1000);
    followT = now;
    if (p && (p.mode === 'walk' || p.path.length)) lastWalk = now;
    const goal = followOn && !orbit && !twist && now - lastWalk < 1500 ? 1 : 0;
    follow += (goal - follow) * (1 - Math.exp(-dt / (goal ? 0.55 : 0.9)));
    if (Math.abs(goal - follow) < 0.003) follow = goal;
  }
  const finish3 = () => O.scene === 'office' ? O.office3d : null;
  const sig3 = () => `${O.worldVer}|${O.look}|${finish3()}|${Math.round(O.day.h)}|${O.weather}|${O.lightsOff ? 1 : 0}|${O.q.fx ? 1 : 0}|${O.qName}`;
  const wantsAA = () => finish3() === 'warm' && O.qName !== 'saver';
  let antialiased = false;

  function createRenderer(antialias) {
    const device = new THREE.WebGLRenderer({ alpha: true, antialias, powerPreference: 'default' });
    device.setPixelRatio(1);
    device.outputColorSpace = THREE.LinearSRGBColorSpace;
    device.setClearColor(0x000000, 0);
    return device;
  }
  function releaseRenderer(device) {
    device.dispose(); device.forceContextLoss(); device.domElement.remove();
  }
  function setup() {
    antialiased = wantsAA();
    renderer = createRenderer(antialiased);
    cv = renderer.domElement;
    cv.className = 'office-3d';
    cv.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;opacity:0';
    O.canvas.before(cv);
    scene = new THREE.Scene();
    root = new THREE.Group();
    scene.add(root);
    camera = new THREE.PerspectiveCamera(ISO_FOV, 1, 1, 1000);
  }
  function discardJob() {
    if (job?.replacement) releaseRenderer(job.replacement);
    job = null;
  }
  function teardown() {
    discardJob();
    dropScene(built); built = null;
    for (const d of dyns.values()) dropDyn(d);
    dyns.clear();
    if (renderer) releaseRenderer(renderer);
    renderer = cv = scene = camera = root = null;
  }

  /* ---------------- materials and textures ---------------- */
  function canvasTex(c, mips) {
    const t = new THREE.CanvasTexture(c);
    t.premultiplyAlpha = true;                 // straight from the canvas: no dark fringes round cut-outs
    t.flipY = false;                           // a flipped upload took a slow path (150 ms for one page)
    t.generateMipmaps = mips;
    t.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
    return t;
  }
  // painted over whatever is behind it, in order, like the 2.5D canvas (no depth test: the order is the 2.5D order)
  const cardMat = (map) => new THREE.MeshBasicMaterial({ map, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor });

  /* ---------------- building the scene (a generator: pump() runs it a few ms per frame) ---------------- */
  function* make(sig, finish, device) {
    K.bind();
    const w = O.world, kq = TEX_K[O.qName] || TEX_K.balanced;
    // close to the 2.5D view's own scale: use that, so the sprites and lettering it has already made are reused
    const k = O.scale > kq * 0.75 && O.scale < kq * 1.3 ? O.scale : kq;
    const maxTex = Math.min(8192, device.capabilities.maxTextureSize);
    const ctx = { office: O, t: 0, dark: O.day.dark };
    const shapes = new Map();   // object -> its real shape (or null: a card)

    // 1. the floor picture: the 2.5D cache's base when it holds the whole office (nothing to paint), else the same
    //    picture painted here a band at a time (a canvas paints on the GPU when first read: one band per frame)
    const c2 = O.cache;
    let baseCv, bx0, by0, kb;
    // (not when it is much coarser than the 3D textures: zoomed out on a phone it was a third of the size, a blurry floor)
    // (nor with the garden: the 2.5D picture holds it all round, twice the size; here the ground has its own texture)
    if (!w.garden && c2 && c2.mode === 'full' && c2.sig === O.cacheSig() && c2.w <= maxTex && c2.h <= maxTex && c2.scale >= k * 0.8) { baseCv = c2.base; bx0 = c2.x0; by0 = c2.y0; kb = c2.scale; }
    else {
      const b = O.bounds(true, true), bw = b.x1 - b.x0, bh = b.y1 - b.y0;
      kb = Math.min(k, (maxTex - 4) / Math.max(bw, bh)); bx0 = b.x0; by0 = b.y0;
      baseCv = document.createElement('canvas');
      baseCv.width = Math.ceil(bw * kb); baseCv.height = Math.ceil(bh * kb);
      const bc = baseCv.getContext('2d'), bands = Math.max(1, Math.ceil((baseCv.width * baseCv.height) / 2.5e6));
      for (let i = 0; i < bands; i++) {
        const y0 = Math.floor((baseCv.height * i) / bands), y1 = Math.floor((baseCv.height * (i + 1)) / bands);
        bc.save(); bc.beginPath(); bc.rect(0, y0, baseCv.width, y1 - y0); bc.clip();
        bc.setTransform(kb, 0, 0, kb, -bx0 * kb, -by0 * kb);
        O.paintBase(bc, true);
        bc.restore();
        bc.getImageData(0, y0, 1, 1);
        yield 'floor band';
      }
    }
    const base = baseGeometry(w, (px, py) => [((px - bx0) * kb) / baseCv.width, ((py - by0) * kb) / baseCv.height]);
    base.cv = baseCv;
    yield 'floor shape';

    // 1b. the garden round the building (office.surround = 'zen'): its own texture, only the flat ground. The 2.5D floor
    //     picture has the back walls painted over the ground behind them, which the camera can see from here
    let ground = null;
    const gi = w.garden && O.groundInfo();
    if (gi) {
      const gb = gi.px, gw = gb.x1 - gb.x0, gh = gb.y1 - gb.y0, kg = Math.min(k * 0.65, (maxTex - 4) / Math.max(gw, gh));
      const gcv = document.createElement('canvas');
      gcv.width = Math.ceil(gw * kg); gcv.height = Math.ceil(gh * kg);
      const gc = gcv.getContext('2d'), bands = Math.max(1, Math.ceil((gcv.width * gcv.height) / 2.5e6));
      for (let i = 0; i < bands; i++) {
        const y0 = Math.floor((gcv.height * i) / bands), y1 = Math.floor((gcv.height * (i + 1)) / bands);
        gc.save(); gc.beginPath(); gc.rect(0, y0, gcv.width, y1 - y0); gc.clip();
        gc.setTransform(kg, 0, 0, kg, -gb.x0 * kg, -gb.y0 * kg);
        O.paintGround(gc);
        gc.restore();
        gc.getImageData(0, y0, 1, 1);
        yield 'ground band';
      }
      ground = { cv: gcv, geo: groundGeometry(gi, (px, py) => [((px - gb.x0) * kg) / gcv.width, ((py - gb.y0) * kg) / gcv.height]) };
      yield 'ground shape';
    }

    // 2. every static item gets a slot in an atlas page, in depth order (so a run of items in order stays on one page).
    //    Low pieces painted into the floor (cushions round the lounge table) also stand up in 3D: they go first, under
    //    everything, like the floor they are part of in 2.5D (the floor picture keeps its flat copy: 0.13 high, it hides)
    const raised = [], scratch = document.createElement('canvas').getContext('2d');
    for (const ob of w.objects) {
      if (!ob.flat || CARD_TYPES.has(ob.type) || FLAT_TYPES.has(ob.type)) continue;
      let rec = null;
      try { rec = K.record(() => K.drawObject(scratch, ob, ctx)); } catch { continue; }
      const s = rec.some((b) => b[5] > 0.05) ? solidOf(rec, ob.type) : null;
      if (!s) continue;
      const el = K.elAt(ob.x + 0.5, ob.y + 0.5), r0 = K.objRect(ob);
      shapes.set(ob, s);
      raised.push({ key: -1e9 + raised.length, o: ob, el, rect: { ...r0, y: r0.y - el * ZU }, draw: (c, cx) => { c.save(); c.translate(0, -el * ZU); K.drawObject(c, ob, cx); c.restore(); } });
    }
    yield 'raised';
    const PAGE = Math.min(2048, maxTex), S = raised.concat(w.statics), slots = [];
    let page = 0, x = 0, y = 0, rowH = 0;
    const used = [0];
    for (const it of S) {
      const r = it.rect, kk = Math.min(k, (PAGE - 2 * GUT) / r.w, (PAGE - 2 * GUT) / r.h);
      const sw = Math.ceil(r.w * kk) + 2 * GUT, sh = Math.ceil(r.h * kk) + 2 * GUT;
      if (x + sw > PAGE) { x = 0; y += rowH; rowH = 0; }
      if (y + sh > PAGE) { page++; x = 0; y = 0; rowH = 0; used.push(0); }
      slots.push({ page, x, y, kk });
      x += sw; rowH = Math.max(rowH, sh); used[page] = Math.max(used[page], y + sh);
    }
    const pages = used.map((h) => { const c = document.createElement('canvas'); c.width = PAGE; c.height = Math.max(4, h); return c; });
    yield;
    // 3. draw them, each alone and clipped to its own rect
    for (let i = 0; i < S.length; i++) {
      const it = S[i], r = it.rect, sl = slots[i], g = pages[sl.page].getContext('2d');
      g.save();
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.beginPath(); g.rect(sl.x + GUT, sl.y + GUT, r.w * sl.kk, r.h * sl.kk); g.clip();
      g.setTransform(sl.kk, 0, 0, sl.kk, sl.x + GUT - r.x * sl.kk, sl.y + GUT - r.y * sl.kk);
      g.lineJoin = 'round'; g.lineCap = 'round';
      const learn = it.o && !it.geo && !FLAT_TYPES.has(it.o.type) && !shapes.has(it.o);
      try {
        K.bind();
        if (learn) shapes.set(it.o, formFromRec(K.record(() => it.draw(g, ctx)), it.o.type, finish));
        else it.draw(g, ctx);
      } catch (e) { O.report(e, '3d item'); }
      g.restore();
      // the canvas only records the drawing; the GPU paints it when someone first reads it. Make that happen in this
      // slice, not all at once later (it was 120 ms in one frame)
      if (performance.now() - sliceT0 > SLICE_MS * 0.5) g.getImageData(0, 0, 1, 1);
      yield 'item ' + (it.o ? it.o.type : it.geo ? Object.keys(it.geo)[0] : '?');
    }
    // 4. a small alpha map per page, so a click goes through the clear parts of a card to what is behind it
    const masks = [];
    for (const pc of pages) {
      const mw = Math.max(1, pc.width >> 2), mh = Math.max(1, pc.height >> 2), mc = document.createElement('canvas');
      mc.width = mw; mc.height = mh;
      const mg = mc.getContext('2d', { willReadFrequently: true });
      mg.drawImage(pc, 0, 0, mw, mh);
      const d = mg.getImageData(0, 0, mw, mh).data, a = new Uint8Array(mw * mh);
      for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3];
      masks.push({ a, w: mw, h: mh });
      mc.width = mc.height = 0;
      yield 'mask';
    }
    // 5. quads per item (a card, a plane, or a piece's real faces), positions filled in for the cards' current turn
    const anchors = new Map(), st = [];
    const perPage = pages.map(() => 0);
    for (let i = 0; i < S.length; i++) {
      const it = S[i], sl = slots[i], pc = pages[sl.page];
      const e = { key: it.key, page: sl.page, rect: it.rect, kk: sl.kk, sx: sl.x + GUT, sy: sl.y + GUT, pw: pc.width, ph: pc.height };
      shapeOf(e, it, anchors, shapes);
      e.q = perPage[sl.page]; perPage[sl.page] += e.nq;
      st.push(e);
    }
    const pageObjs = pages.map((pc, p) => {
      const n = perPage[p];
      const geo = new THREE.BufferGeometry();
      const pos = new THREE.BufferAttribute(new Float32Array(n * 12), 3), uv = new THREE.BufferAttribute(new Float32Array(n * 8), 2);
      pos.setUsage(THREE.DynamicDrawUsage);
      const idx = new (n * 4 > 65535 ? Uint32Array : Uint16Array)(n * 6);
      for (let q = 0; q < n; q++) idx.set([q * 4, q * 4 + 1, q * 4 + 2, q * 4, q * 4 + 2, q * 4 + 3], q * 6);
      geo.setAttribute('position', pos); geo.setAttribute('uv', uv); geo.setIndex(new THREE.BufferAttribute(idx, 1));
      const tex = canvasTex(pc, true);
      return { geo, pos, uv, tex, mat: cardMat(tex), pool: [], cv: pc };
    });
    for (const e of st) {
      const U = pageObjs[e.page].uv.array, r = e.rect;
      // (clamped into the item's own rect: a corner just past it would take a neighbour's pixels)
      e.uvs.forEach(([px, py], j) => { U[e.q * 8 + j * 2] = (e.sx + clamp(px - r.x, 0, r.w) * e.kk) / e.pw; U[e.q * 8 + j * 2 + 1] = (e.sy + clamp(py - r.y, 0, r.h) * e.kk) / e.ph; });
    }
    yield;
    // 6. the textures go up to the GPU one per frame (a first frame with all of them at once would stall)
    base.tex = canvasTex(baseCv, true);
    if (device.initTexture) device.initTexture(base.tex);
    yield 'floor upload';
    for (const po of pageObjs) { if (device.initTexture) device.initTexture(po.tex); yield 'page upload'; }
    base.mesh = new THREE.Mesh(base.geo, new THREE.MeshBasicMaterial({ map: base.tex, side: THREE.DoubleSide }));
    if (ground) {
      ground.tex = canvasTex(ground.cv, true);
      if (device.initTexture) device.initTexture(ground.tex);
      yield 'ground upload';
      // see-through where the plinth fades out below; depth-tested, so the floor above hides the part under the building
      ground.mesh = new THREE.Mesh(ground.geo, new THREE.MeshBasicMaterial({ map: ground.tex, transparent: true, side: THREE.DoubleSide,
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor }));
      ground.mesh.renderOrder = -1;
      if (finish === 'warm') {
        ground.bamboo = bambooMesh(gi);
        ground.mesh.add(ground.bamboo);
      }
    }
    return { sig, finish, k, shapes, base, ground, st, keys: Float64Array.from(st.map((e) => e.key)), pages: pageObjs, masks, yaw: null, world: w };
  }
  // the garden's ground and the two faces of its plinth (south, east), with the ground picture on them
  function groundGeometry(gi, uvOf) {
    const pos = [], uv = [], idx = [], { x0, y0, x1, y1, z } = gi, zb = z - gi.wall;
    const quad = (...pts) => { const n = pos.length / 3; for (const [x, y, zz] of pts) { pos.push(x, zz * ZK, y); uv.push(...uvOf(...P(x, y, zz))); } idx.push(n, n + 1, n + 2, n, n + 2, n + 3); };
    quad([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]);
    quad([x0, y1, z], [x1, y1, z], [x1, y1, zb], [x0, y1, zb]);
    quad([x1, y0, z], [x1, y1, z], [x1, y1, zb], [x1, y0, zb]);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    return geo;
  }
  // A single mesh for the two banks of bamboo. The ground texture is
  // horizontal, so painting the grove there would flatten it as we orbit.
  function bambooMesh({ x0, y0, x1, y1, z }) {
    const pos = [], rgb = [];
    let seed = 379;
    const random = () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296);
    const tri = (a, b, c, col) => { pos.push(...a, ...b, ...c); rgb.push(...col, ...col, ...col); };
    const stalk = (x, y) => {
      const h = (3.55 + random() * 1.6) * ZK, base = z * ZK, top = h + base;
      const r = 0.047 + random() * 0.028;
      const ring = (i, at) => [x + Math.cos(i * Math.PI / 2) * r, at, y + Math.sin(i * Math.PI / 2) * r];
      for (let i = 0; i < 4; i++) {
        const color = i === 0 ? [0.61, 0.68, 0.21] : [0.22, 0.38, 0.14];
        tri(ring(i, base), ring(i + 1, base), ring(i, top), color);
        tri(ring(i + 1, base), ring(i + 1, top), ring(i, top), color);
      }
      for (let i = 0; i < 12; i++) {
        const angle = random() * Math.PI * 2, dx = Math.cos(angle), dy = Math.sin(angle);
        const a = top - random() * 0.98, l = 0.32 + random() * 0.43;
        const color = [0.23 + random() * 0.34, 0.38 + random() * 0.25, 0.16];
        const tip = [x + dx * l, a - random() * 0.3, y + dy * l];
        const mid = (s) => [x + dx * l / 2 + dy * s, a + 0.1 + s, y + dy * l / 2 - dx * s];
        tri([x, a, y], mid(0.065), mid(-0.065), color);
        tri(mid(-0.065), mid(0.065), tip, color);
      }
    };
    for (let x = x0; x < x1; x += 0.29) stalk(x, y0 + 0.3 + random() * 1.4);
    for (let y = y0; y < y1; y += 0.29) stalk(x0 + 0.3 + random() * 1.4, y);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(rgb, 3));
    return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  }
  function dropScene(s) {
    if (!s) return;
    if (s.ground?.bamboo) { s.ground.bamboo.geometry.dispose(); s.ground.bamboo.material.dispose(); }
    if (s.ground) { if (s.ground.mesh) { root && root.remove(s.ground.mesh); s.ground.mesh.material.dispose(); } s.ground.geo.dispose(); if (s.ground.tex) s.ground.tex.dispose(); s.ground.cv.width = s.ground.cv.height = 0; }
    if (s.base.mesh) { root && root.remove(s.base.mesh); s.base.mesh.material.dispose(); }
    s.base.geo.dispose(); if (s.base.tex) s.base.tex.dispose();
    if (s.base.cv && (!O.cache || O.cache.base !== s.base.cv)) s.base.cv.width = s.base.cv.height = 0;   // not the 2.5D cache's own
    for (const p of s.pages) { for (const mm of p.pool) { root && root.remove(mm); mm.geometry.dispose(); } p.geo.dispose(); p.tex.dispose(); p.mat.dispose(); p.cv.width = p.cv.height = 0; }
  }

  // the floor, the steps between levels, the outer walls and the building's front faces, with the floor picture on them
  function baseGeometry(w, uvOf) {
    const pos = [], uv = [], idx = [];
    const quad = (...pts) => {
      const n = pos.length / 3;
      for (const [x, y, z] of pts) { pos.push(x, z * ZK, y); uv.push(...uvOf(...P(x, y, z))); }
      idx.push(n, n + 1, n + 2, n, n + 2, n + 3);
    };
    const T = (x, y) => (w.tiles[y] && w.tiles[y][x]) || null;
    const el = (x, y) => { const t = T(x, y); return (t && t.el) || 0; };
    for (let y = 0; y < w.H; y++) for (let x = 0; x < w.W; x++) {
      const t = T(x, y);
      if (!t) continue;
      if (w.ring) { const z = K.elAt(x + 0.5, y + 0.5); quad([x, y, z], [x + 1, y, z], [x + 1, y + 1, z], [x, y + 1, z]); continue; }
      if (t.ramp) {
        const z0 = t.ramp.dir > 0 ? t.ramp.a : t.ramp.b, z1 = t.ramp.dir > 0 ? t.ramp.b : t.ramp.a;
        quad([x, y, z0], [x + 1, y, z0], [x + 1, y + 1, z1], [x, y + 1, z1]);
      } else { const e = t.el || 0; quad([x, y, e], [x + 1, y, e], [x + 1, y + 1, e], [x, y + 1, e]); }
      const e = el(x, y), back = y > 0 ? el(x, y - 1) : e, left = x > 0 ? el(x - 1, y) : e;
      if (back > e) quad([x, y, e], [x + 1, y, e], [x + 1, y, back], [x, y, back]);
      if (left > e) quad([x, y, e], [x, y + 1, e], [x, y + 1, left], [x, y, left]);
      if (e > 0 && y === w.H - 1) quad([x, y + 1, 0], [x + 1, y + 1, 0], [x + 1, y + 1, e], [x, y + 1, e]);
      if (e > 0 && x === w.W - 1) quad([x + 1, y, 0], [x + 1, y + 1, 0], [x + 1, y + 1, e], [x + 1, y, e]);
    }
    if (w.kind !== 'village' && !w.ring) {
      // standing in the garden the building goes down to the ground; else the tower goes down into the clouds
      const WH = w.atrium ? w.top - 0.4 : K.WALL_H, D = w.garden ? -K.SLAB : -(K.SLAB + K.TOWER_DEEP);
      quad([0, 0, 0], [w.W, 0, 0], [w.W, 0, WH], [0, 0, WH]);     // the back walls (north, west)
      quad([0, 0, 0], [0, w.H, 0], [0, w.H, WH], [0, 0, WH]);
      quad([0, w.H, 0], [w.W, w.H, 0], [w.W, w.H, D], [0, w.H, D]);   // the slab and the building below (south, east)
      quad([w.W, 0, 0], [w.W, w.H, 0], [w.W, w.H, D], [w.W, 0, D]);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    return { geo };
  }

  // where a card stands: on the floor under the front of its object (the bottom of its 2.5D rect), on its level. The
  // tile-wide slices of a long object (a counter, the pool table, the village hall) all stand on the object's one plane,
  // side by side, so they read as one piece (each slice on its own plane made a staircase from a low angle)
  function anchorOf(it, anchors) {
    const el = it.el || 0;
    if (it.o) {
      let a = anchors && anchors.get(it.o);
      if (!a) { const r = K.objRect(it.o); a = inv(r.x + r.w / 2, r.y + r.h - 8, 0); if (anchors) anchors.set(it.o, a); }
      return [a[0], a[1], el];
    }
    const r = it.rect, [x, y] = inv(r.x + r.w / 2, r.y + r.h - (it.sliced ? 2 : 6), el);
    return [x, y, el];
  }
  // a static item's quad: an upright plane along its wall, a flat one at its height, or a card facing the camera
  function shapeOf(e, it, anchors, shapes) {
    const el = it.el || 0, r = it.rect;
    let wall = it.geo && it.geo.wall;
    // the walls of your house in the village: an upright panel per tile along the wall, all the same height (as a card it
    // turned with the camera; fitted to its picture the tops made a saw edge)
    if (!wall && it.o && it.o.type === 'homewall') {
      const o = it.o, hm = O.world.home || {}, first = o.seg === 'N' ? o.x === hm.x : o.y === hm.y, e = first ? 0.25 : 0;
      wall = o.seg === 'N' ? [o.x - e, o.y, o.x + 1, o.y, 0, 3] : [o.x, o.y - e, o.x, o.y + 1, 0, 3];
    }
    if (!wall && it.o && it.o.type === 'sign') { const o = it.o, h = (K.OBJ_BOX.sign || [2.4])[0]; wall = [o.dx, o.line, o.dx + o.dw, o.line, 0, h]; }
    if (wall) {
      const [ax, ay, bx, by, z0, z1] = wall, L = Math.hypot(bx - ax, by - ay) || 1, ux = ((bx - ax) / L) * 0.06, uy = ((by - ay) / L) * 0.06;
      const za = z0 + el - 0.12, zb = z1 + el + 0.12;
      e.kind = 'plane';
      e.pts = [[ax - ux, ay - uy, zb], [bx + ux, by + uy, zb], [bx + ux, by + uy, za], [ax - ux, ay - uy, za]];
    } else if ((it.geo && it.geo.flat != null) || (it.o && FLAT_TYPES.has(it.o.type))) {
      const z = (it.geo && it.geo.flat != null ? it.geo.flat : 0.02) + el;
      e.kind = 'plane';
      e.pts = [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]].map(([px, py]) => [...inv(px, py, z), z]);
    } else Object.assign(e, formOf(it, it.o && shapes.get(it.o), anchors, r));
    if (e.kind === 'plane') e.quads = [e.pts];
    e.nq = e.quads.length + (e.card ? 1 : 0);
    e.uvs = e.quads.flat().map((p) => P(...p));
    if (e.card) e.uvs.push(...cardUvRows(e.card, r));
  }
  // an item's 3D form: fixed quads (a piece's real faces, a base) and/or a card standing in the middle or front of it
  function formOf(it, s, anchors, r) {
    const el = it.el || 0, sp = sliceSpan(it);
    let quads = s ? quadsOf(s, el, sp[0], sp[1], needOf(r, el)) : [];
    if (s && s.board && quads.length) {
      // a board: exactly the part of its upright plane that shows the 2.5D picture (as wide as the picture, the top and
      // bottom edges along the picture's), so no corner falls outside it and the face is never squeezed or cut
      const zt = (x, y) => ((x + y) * HY - r.y) / ZU, zb = (x, y) => Math.max(el, ((x + y) * HY - r.y - r.h) / ZU);
      if (s.board === 'x') { const m = quads[0][0][1], x0 = r.x / HX + m, x1 = (r.x + r.w) / HX + m; quads = [[[x0, m, zt(x0, m)], [x1, m, zt(x1, m)], [x1, m, zb(x1, m)], [x0, m, zb(x0, m)]]]; }
      else { const m = quads[0][0][0], y0 = m - (r.x + r.w) / HX, y1 = m - r.x / HX; quads = [[[m, y0, zt(m, y0)], [m, y1, zt(m, y1)], [m, y1, zb(m, y1)], [m, y0, zb(m, y0)]]]; }
    }
    let card = null;
    if (s && s.ped) {
      const b = s.back, h = b.r / Math.SQRT2;   // the far point of the top as the 2.5D camera sees it
      card = { at: [b.cx - h, b.cy - h, el], back: b };
      cardShape(card, r, P(b.cx - h, b.cy - h, el + s.top)[1]);
      if (card.zt - card.zb < 0.02) card = null;   // nothing stands on the base (a column: all of it is the base)
    } else if (!quads.length) { card = { at: it.at || anchorOf(it, anchors) }; cardShape(card, r); }
    return { kind: quads.length ? 'mesh' : 'card', quads, card };
  }
  // the picture rows a card shows (down to its cut)
  const cardUvRows = (c, r) => { const b = Math.min(r.y + r.h, c.cut); return [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, b], [r.x, b]]; };
  // the tile column a slice of a long piece covers (its key holds the tile); a whole piece: everything
  function sliceSpan(it) {
    if (!it.sliced) return [];
    const W = O.world.W, n = Math.floor(it.key / 10), x = n % (W + 1);
    return [x, x + 1];
  }
  // a card's extent round its anchor: across (tiles) and up (height units), from its 2.5D rect
  function cardShape(e, r, cut = Infinity) {
    const [ax, ay, az] = e.at, [pxA, pyA] = P(ax, ay, az);
    e.pxA = pxA; e.pyA = pyA; e.cut = cut;
    e.a0 = (r.x - pxA) / UPX; e.a1 = (r.x + r.w - pxA) / UPX;
    e.zt = az + (pyA - r.y) / ZU; e.zb = az + (pyA - Math.min(r.y + r.h, cut)) / ZU;
  }
  // card corners for the camera's turn: across = the screen's right in the 2.5D view, turned with the camera
  function cardCorners(e, sx, sy, out, o) {
    // standing on the far edge of a round base: that edge moves round it as the camera turns
    const [ax, ay] = e.back ? [e.back.cx + e.back.r * sy, e.back.cy - e.back.r * sx] : e.at;
    e.cur = [ax, ay, e.at[2]];
    const c = [[e.a0, e.zt], [e.a1, e.zt], [e.a1, e.zb], [e.a0, e.zb]];
    for (let j = 0; j < 4; j++) { const [a, z] = c[j]; out[o + j * 3] = ax + sx * a; out[o + j * 3 + 1] = z * ZK; out[o + j * 3 + 2] = ay + sy * a; }
  }
  function placeStatics(s, yaw) {
    const sx = Math.sin(rad(yaw)), sy = -Math.cos(rad(yaw));
    for (const e of s.st) {
      const A = s.pages[e.page].pos.array, o = e.q * 12;
      if (s.yaw == null) e.quads.flat().forEach(([x, y, z], j) => { A[o + j * 3] = x; A[o + j * 3 + 1] = z * ZK; A[o + j * 3 + 2] = y; });
      if (e.card) cardCorners(e.card, sx, sy, A, o + e.quads.length * 12);
    }
    for (const p of s.pages) p.pos.needsUpdate = true;
    s.yaw = yaw;
  }

  /* ---------------- people and everything that changes ---------------- */
  // the rect a moving item is drawn into: its own, or (on a piece of furniture with a real shape) the whole piece's
  function dynRect(it) {
    if (!it.o || it.actor) return it.rect;
    const s = built.shapes.get(it.o);
    if (!s) return it.rect;
    const q = formOf(it, s, null, it.rect).quads.flat().map((p) => P(...p));
    let x0 = it.rect.x, y0 = it.rect.y, x1 = x0 + it.rect.w, y1 = y0 + it.rect.h;
    for (const [px, py] of q) { x0 = Math.min(x0, px); y0 = Math.min(y0, py); x1 = Math.max(x1, px); y1 = Math.max(y1, py); }
    return { x: Math.floor(x0) - 1, y: Math.floor(y0) - 1, w: Math.ceil(x1 - x0) + 3, h: Math.ceil(y1 - y0) + 3 };
  }
  function dynFor(it, k) {
    let d = dyns.get(it.id);
    const kd = it.actor ? k * 1.3 : k;
    const r = dynRect(it), w = Math.ceil(r.w * kd) + 2, h = Math.ceil(r.h * kd) + 2;
    it.r3 = r;
    if (d && (d.cv.width < w || d.cv.height < h)) { dropDyn(d); d = null; }
    if (!d) {
      const c = document.createElement('canvas');
      // people: room for every pose (lying down, a cue, running) so the canvas never has to change size
      c.width = it.actor ? Math.max(w, Math.ceil(124 * kd) + 2) : w; c.height = it.actor ? Math.max(h, Math.ceil(124 * kd) + 2) : h;
      const tex = canvasTex(c, false);
      const mesh = new THREE.Mesh(quadGeo(1), cardMat(tex));
      mesh.frustumCulled = false;
      root.add(mesh);
      d = { cv: c, g: c.getContext('2d'), tex, mesh, geo: mesh.geometry, cap: 1, state: null, kd, e: {} };
      dyns.set(it.id, d);
    }
    return d;
  }
  // a geometry with room for n quads
  function quadGeo(n) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12 * n), 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(8 * n), 2));
    const idx = []; for (let q = 0; q < n; q++) idx.push(q * 4, q * 4 + 1, q * 4 + 2, q * 4, q * 4 + 2, q * 4 + 3);
    geo.setIndex(idx); geo.setDrawRange(0, 6 * n);
    return geo;
  }
  function dropDyn(d) { if (root) root.remove(d.mesh); d.geo.dispose(); d.mesh.material.dispose(); d.tex.dispose(); d.cv.width = d.cv.height = 0; }
  function updateDyn(d, it, yaw, ctx, ver) {
    const r = it.r3 || it.rect, st = `${it.state}|${r.x},${r.y},${r.w},${r.h}|${ver}`;
    let changed = false;
    // a moving piece of furniture never drawn among the statics (a screen, the aquarium ...): learn its shape the first time
    const learn = it.o && !it.actor && !FLAT_TYPES.has(it.o.type) && !built.shapes.has(it.o);
    if (st !== d.state || learn) {
      d.state = st; changed = true;
      const g = d.g;
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, d.cv.width, d.cv.height);
      g.setTransform(d.kd, 0, 0, d.kd, 1 - r.x * d.kd, 1 - r.y * d.kd); g.lineJoin = 'round'; g.lineCap = 'round';
      try {
        K.bind();
        if (learn) { built.shapes.set(it.o, formFromRec(K.record(() => it.draw(g, ctx)), it.o.type, built.finish)); d.state = null; }   // drawn again next frame, on its shape
        else it.draw(g, ctx);
      } catch (e) { O.report(e, '3d ' + it.id); }
      d.tex.needsUpdate = true;
    }
    const e = d.e, s = it.o && !it.actor ? built.shapes.get(it.o) : null;
    Object.assign(e, formOf(it, s, null, r));
    const n = e.quads.length + (e.card ? 1 : 0);
    const pk = `${r.x},${r.y},${r.w},${r.h},${n},${e.card ? `${e.card.at[0].toFixed(3)},${e.card.at[1].toFixed(3)},${e.card.at[2].toFixed(3)},${yaw.toFixed(2)}` : ''}`;
    if (pk !== d.pk) {
      d.pk = pk; changed = true;
      if (n > d.cap) { d.geo.dispose(); d.mesh.geometry = d.geo = quadGeo(n); d.cap = n; }
      const A = d.geo.attributes.position.array, U = d.geo.attributes.uv.array;
      const uv = (j, px, py) => { U[j * 2] = (1 + clamp(px - r.x, 0, r.w) * d.kd) / d.cv.width; U[j * 2 + 1] = (1 + clamp(py - r.y, 0, r.h) * d.kd) / d.cv.height; };
      e.quads.flat().forEach(([x, y, z], j) => { A[j * 3] = x; A[j * 3 + 1] = z * ZK; A[j * 3 + 2] = y; uv(j, ...P(x, y, z)); });
      if (e.card) {
        const j0 = e.quads.length * 4;
        cardCorners(e.card, Math.sin(rad(yaw)), -Math.cos(rad(yaw)), A, j0 * 3);
        cardUvRows(e.card, r).forEach(([px, py], j) => uv(j0 + j, px, py));
      }
      d.geo.setDrawRange(0, n * 6);
      d.geo.attributes.position.needsUpdate = true; d.geo.attributes.uv.needsUpdate = true;
    }
    e.rect = r; e.actor = !!it.actor; e.figure = it.figure;
    return changed;
  }

  /* ---------------- the camera ---------------- */
  function camState() {
    const W = O.canvas.width, H = O.canvas.height, s2 = O.scale || 1, t = ease(m);
    const [tx, ty] = inv((W / 2 - O.tx) / s2, (H / 2 - O.ty) / s2, 0);   // the floor point in the middle of the screen
    // Keep the near side of the diorama in frame at "whole office".
    // Ease back into the regular perspective as the user zooms or walks.
    const overview = built.finish === 'warm'
      ? ease(clamp(2 - O.zoom, 0, 1)) * (1 - ease(follow)) : 0;
    const fov = lerp(ISO_FOV, lerp(DOWN.fov, 9, overview), t), yaw = ISO_YAW + user.yaw * t;
    let elev = lerp(ISO_ELEV, user.elev + (ISO_ELEV - DOWN.elev) * overview, t), d = H / (s2 * UPX) / (2 * Math.tan(rad(fov) / 2));   // keeps the 2.5D framing at that point
    let cx = tx, cy = ty, cz = 0;
    const desk = O.taskCam;
    if (desk?.aim) {
      const { x, y, z, k } = desk.aim;
      return { W, H, tx: lerp(tx, x, k), ty: lerp(ty, y, k), tz: z * k, fov, elev, yaw, d,
        offsetX: desk.right * O.dpr * k / 2, offsetY: desk.bottom * O.dpr * k / 2 };
    }
    const f = ease(follow) * t, p = O.player;
    if (f > 0 && p) {   // walking: look at you from lower and closer
      cx = lerp(tx, p.x, f); cy = lerp(ty, p.y, f); cz = (K.elAt(p.x, p.y) + 0.8) * f;
      elev = Math.max(8, elev - FOLLOW_DROP * f); d *= 1 - FOLLOW_NEAR * f;
    }
    return { W, H, tx: cx, ty: cy, tz: cz, fov, elev, yaw, d };
  }
  function placeCamera(c) {
    const ce = Math.cos(rad(c.elev));
    const ty0 = (c.tz || 0) * ZK;
    camera.position.set(c.tx + c.d * ce * Math.cos(rad(c.yaw)), ty0 + c.d * Math.sin(rad(c.elev)), c.ty + c.d * ce * Math.sin(rad(c.yaw)));
    camera.up.set(0, 1, 0);
    camera.lookAt(c.tx, ty0, c.ty);
    camera.fov = c.fov; camera.aspect = c.W / c.H;
    if (c.offsetX || c.offsetY) camera.setViewOffset(c.W, c.H, c.offsetX, c.offsetY, c.W, c.H);
    else if (camera.view?.enabled) camera.clearViewOffset();
    camera.near = Math.max(0.05, c.d - 160); camera.far = c.d + 260;
    camera.updateProjectionMatrix(); camera.updateMatrixWorld();
    cam.yaw = c.yaw;
  }

  /* ---------------- each frame ---------------- */
  function frame() {
    if (!api.on || !built) return;
    frameNo++;
    const now = performance.now();
    if (m !== mGoal) {
      const t = clamp((now - mT0) / (mDur * 1000), 0, 1);
      m = lerp(mFrom, mGoal, t);
      if (t >= 1) m = mGoal;
    }
    if (!want && !starting && m === 0) return finishLeave();
    const W = O.canvas.width, H = O.canvas.height;
    if (cv.width !== W || cv.height !== H) renderer.setSize(W, H, false);
    stepFollow(now);
    const c = camState();
    placeCamera(c);
    if (built.yaw == null || Math.abs(built.yaw - c.yaw) > 0.01) placeStatics(built, c.yaw);
    // night: the 2.5D view darkens the screen with a layer; here the same colour is mixed into the scene
    const lightsOff = !!O.lightsOff && O.scene !== 'village', dk = lightsOff ? Math.max(O.day.dark, 0.8) : O.day.dark, a = O.nightOpacity(lightsOff, dk);
    const tc = [1 - a + a * (16 / 255), 1 - a + a * (18 / 255), 1 - a + a * (52 / 255)], ts = tc.map((v) => v.toFixed(3)).join();
    let dirty = ts !== tintSig;
    if (dirty) {
      tintSig = ts;
      built.base.mesh.material.color.setRGB(...tc);
      if (built.ground) built.ground.mesh.material.color.setRGB(...tc);
      if (built.ground?.bamboo) built.ground.bamboo.material.color.setRGB(...tc);
      for (const p of built.pages) p.mat.color.setRGB(...tc);
    }
    // people and animated things: redrawn only when their state changes, then put in the 2.5D order among the furniture
    const ctx = { office: O, t: O.t, dark: O.day.dark };
    const items = O.collectItems(ctx, true).sort((p, q) => p.key - q.key);
    const ver = built.sig;
    let order = 0, i = 0;
    const st = built.st, keys = built.keys, n = st.length, used = built.pages.map(() => 0);
    const chunk = (from, to) => {   // statics [from, to): one draw call per page they span
      while (from < to) {
        const p = st[from].page; let e = from;
        while (e < to && st[e].page === p) e++;
        const po = built.pages[p];
        let mm = po.pool[used[p]];
        if (!mm) {
          const g = new THREE.BufferGeometry();
          g.setAttribute('position', po.pos); g.setAttribute('uv', po.uv); g.setIndex(po.geo.index);
          mm = new THREE.Mesh(g, po.mat); mm.frustumCulled = false; po.pool.push(mm); root.add(mm);
        }
        used[p]++;
        mm.visible = true;
        mm.geometry.setDrawRange(st[from].q * 6, (st[e - 1].q + st[e - 1].nq - st[from].q) * 6);
        mm.renderOrder = order++;
        from = e;
      }
    };
    for (const it of items) {
      let lo = i, hi = n;   // first static drawn after this item (statics with the same key go first, as in 2.5D)
      while (lo < hi) { const mid = (lo + hi) >> 1; if (keys[mid] <= it.key) lo = mid + 1; else hi = mid; }
      chunk(i, lo); i = lo;
      const d = dynFor(it, built.k);
      if (updateDyn(d, it, c.yaw, ctx, ver)) dirty = true;
      d.seen = frameNo; d.mesh.visible = true; d.mesh.renderOrder = order++; d.e.after = i;
    }
    chunk(i, n);
    for (const [id, d] of dyns) if (d.seen !== frameNo) { dropDyn(d); dyns.delete(id); dirty = true; }
    built.pages.forEach((po, p) => { for (let j = used[p]; j < po.pool.length; j++) po.pool[j].visible = false; });
    const sig = `${c.W},${c.H},${c.tx.toFixed(4)},${c.ty.toFixed(4)},${c.tz},${c.offsetX},${c.offsetY},${c.d.toFixed(4)},${c.fov.toFixed(3)},${c.elev.toFixed(3)},${c.yaw.toFixed(3)},${order}`;
    if (sig !== lastSig) { lastSig = sig; dirty = true; pickCache = null; }
    if (dirty || frameNo < 3) { pickCache = null; renderer.render(scene, camera); }
  }

  /* ---------------- going in and out ---------------- */
  function pump() {
    if (want && !renderer) setup();
    if (!renderer) return;
    const stale = !built || built.sig !== sig3() || built.world !== O.world;
    if (want && stale && !job) job = { sig: sig3(), finish: finish3(), aa: wantsAA(), gen: null, t0: performance.now(), steps: 0, stage: 'start' };
    if (job) {
      const t0 = sliceT0 = performance.now();
      try {
        if (!job.gen) {
          // WebGL fixes antialiasing when the context is created. Keep the
          // current scene visible until the replacement has uploaded its maps.
          if (job.aa !== antialiased) job.replacement = createRenderer(job.aa);
          job.gen = make(job.sig, job.finish, job.replacement || renderer);
        }
        for (;;) {
          const s0 = performance.now();
          const r = K.withOfficeFinish(job.finish, () => job.gen.next());
          const sd = performance.now() - s0;
          job.steps++; if (!r.done) job.stage = r.value || job.stage;
          if (sd > 10) { api.slow.push([r.value && r.value.sig ? 'done' : r.value, Math.round(sd)]); if (api.slow.length > 20) api.slow.shift(); }
          if (r.done) {
            if (job.finish !== finish3() || job.aa !== wantsAA() || r.value.world !== O.world) {
              dropScene(r.value); discardJob(); O.wake(); break;
            }
            dropScene(built);
            if (job.replacement) {
              for (const d of dyns.values()) dropDyn(d);
              dyns.clear();
              const next = job.replacement.domElement;
              next.className = cv.className; next.style.cssText = cv.style.cssText;
              cv.replaceWith(next);
              releaseRenderer(renderer);
              renderer = job.replacement; cv = next; antialiased = job.aa;
            }
            built = r.value; job = null;
            root.add(built.base.mesh);
            cv.style.filter = built.finish === 'warm' ? 'saturate(1.16) contrast(1.06)' : '';
            if (built.ground) root.add(built.ground.mesh);
            for (const d of dyns.values()) d.state = null;   // redraw people for the new light
            tintSig = ''; lastSig = '';
            break;
          }
          if (performance.now() - t0 > SLICE_MS) break;
        }
      } catch (e) { discardJob(); O.report(e, '3d build'); if (!api.on) { want = false; O.viewMode = '2.5d'; if (O.onView) O.onView('2.5d', e); teardown(); } }
    }
    if (want && !api.on && built && !job) start();
  }
  function start() {
    api.on = true; lastSig = '';
    cv.style.transition = 'none'; cv.style.opacity = '1';
    const c2 = O.canvas;
    const free = () => {
      const g = O.ctx; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c2.width, c2.height);
      c2.style.transition = 'none'; c2.style.opacity = '1';
      // the 2.5D picture cache stays (its floor is often this scene's floor texture): made again on the way out it
      // cost one 200 ms frame
    };
    if (O.dark) { const d = O.dark.getContext('2d'); d.setTransform(1, 0, 0, 1, 0, 0); d.clearRect(0, 0, O.dark.width, O.dark.height); }
    if (O.onView) O.onView('3d');
    if (instantIn) { instantIn = false; m = mFrom = mGoal = 1; starting = false; free(); return; }
    starting = true;
    m = mFrom = 0; mGoal = 0;
    // the 2.5D picture fades away over the same picture in 3D, then the camera comes down
    c2.style.transition = `opacity ${FADE_MS}ms ease`; c2.style.opacity = '0';
    fadeUntil = performance.now() + FADE_MS + 40;
    setTimeout(() => {
      if (!api.on) return;
      free();
      starting = false;
      go(want ? 1 : 0, ENTER_S);
      O.wake();
    }, FADE_MS + 20);
  }
  function go(goal, secs) { mFrom = m; mGoal = goal; mT0 = performance.now(); mDur = secs; O.wake(); }
  function finishLeave() {
    // back at the 2.5D angle: the 2.5D view draws itself again under the 3D one, then the 3D view fades and is thrown away
    api.on = false;
    O.lastFrame = null; if (O.prev) O.prev.clear(); O.nightSig = '';
    if (O.onView) O.onView('2.5d');
    O.wake();
    const c3 = cv;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (api.on || !c3) return;
      c3.style.transition = `opacity ${FADE_MS}ms ease`; c3.style.opacity = '0';
      setTimeout(() => { if (!api.on && !want) teardown(); }, FADE_MS + 60);
    }));
  }

  /* ---------------- the overlay and clicks ---------------- */
  function project(x, y, z) {
    tmp.set(x, z * ZK, y).project(camera);
    if (tmp.z > 1) return [-1e5, -1e5];
    return [((tmp.x + 1) / 2) * O.canvas.width, ((1 - tmp.y) / 2) * O.canvas.height];
  }
  // how many screen px one 2.5D px is, at a point (for things drawn in 2.5D px over the scene)
  function pxScale(x, y, z) { const a = project(x, y, z), b = project(x, y, z + 1); return Math.abs(b[1] - a[1]) / ZU; }
  function drawFx(c) {
    const fx = (px, py, z, draw) => {
      const [x, y] = inv(px, py, z), [sx, sy] = project(x, y, z), k = pxScale(x, y, z);
      if (!(k > 0) || sx < -200 || sy < -200 || sx > O.canvas.width + 200 || sy > O.canvas.height + 200) return;
      c.save(); c.setTransform(k, 0, 0, k, sx - px * k, sy - py * k); draw(); c.restore();
    };
    for (const p of O.particles) fx(p.x, p.y, p.petal ? 2.6 : 1.5, () => O.drawParticle(c, p));
    const mk = O.clickMarker;
    if (mk) { const z = K.elAt(mk.x, mk.y), [px, py] = P(mk.x, mk.y, z); fx(px, py, z, () => O.drawMarker(c)); }
  }
  // a click or the mouse over the scene -> the 2.5D px that shows the same thing, so every 2.5D click rule just works
  function pick(e) {
    const r = O.canvas.getBoundingClientRect();
    const key = `${e.clientX},${e.clientY},${lastSig}`;
    if (pickCache && pickCache.key === key) return pickCache.v;
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1));
    ray.setFromCamera(ndc, camera);
    const o = ray.ray.origin, d = ray.ray.direction;
    let v = null;
    if (built) {
      const yaw = rad(cam.yaw), nx = Math.cos(yaw), nz = Math.sin(yaw), ax = Math.sin(yaw), az = -Math.cos(yaw);
      // a card: the plane through its anchor facing the camera's turn; across and up give the 2.5D px directly
      const onCard = (e2) => {
        if (!e2) return null;
        const [x0, y0] = e2.cur || e2.at, z0 = e2.at[2], den = d.x * nx + d.z * nz;
        if (Math.abs(den) < 1e-6) return null;
        const t = ((x0 - o.x) * nx + (y0 - o.z) * nz) / den;
        if (t <= 0) return null;
        const hx = o.x + d.x * t, hy = o.y + d.y * t, hz = o.z + d.z * t;
        const a = (hx - x0) * ax + (hz - y0) * az, z = hy / ZK;
        if (a < e2.a0 || a > e2.a1 || z < e2.zb || z > e2.zt) return null;
        return [e2.pxA + a * UPX, e2.pyA - (z - z0) * ZU];
      };
      const onQuad = (pts) => {
        const [p0, p1, , p3] = pts.map(([x, y, z]) => [x, z * ZK, y]);
        const U = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]], Vv = [p3[0] - p0[0], p3[1] - p0[1], p3[2] - p0[2]];
        const N = [U[1] * Vv[2] - U[2] * Vv[1], U[2] * Vv[0] - U[0] * Vv[2], U[0] * Vv[1] - U[1] * Vv[0]];
        const den = d.x * N[0] + d.y * N[1] + d.z * N[2];
        if (Math.abs(den) < 1e-9) return null;
        const t = ((p0[0] - o.x) * N[0] + (p0[1] - o.y) * N[1] + (p0[2] - o.z) * N[2]) / den;
        if (t <= 0) return null;
        const h = [o.x + d.x * t - p0[0], o.y + d.y * t - p0[1], o.z + d.z * t - p0[2]];
        const uu = U[0] * U[0] + U[1] * U[1] + U[2] * U[2], vv = Vv[0] * Vv[0] + Vv[1] * Vv[1] + Vv[2] * Vv[2];
        const s = (h[0] * U[0] + h[1] * U[1] + h[2] * U[2]) / uu, q = (h[0] * Vv[0] + h[1] * Vv[1] + h[2] * Vv[2]) / vv;
        if (s < 0 || s > 1 || q < 0 || q > 1) return null;
        const X = p0[0] + h[0], Y = p0[1] + h[1], Z = p0[2] + h[2];
        const v2 = P(X, Z, Y / ZK); v2.t = t;
        return v2;
      };
      const onItem = (e2) => {   // the card if it is not clear there (drawn last), else the nearest face that is not
        const c = onCard(e2.card);
        if (c && opaque(e2, c[0], c[1])) return c;
        let best = null;
        for (const q of e2.quads) { const h = onQuad(q); if (h && (!best || h.t < best.t) && opaque(e2, h[0], h[1])) best = h; }
        return best;
      };
      const opaque = (e2, px, py) => {
        const mk = built.masks[e2.page], u = (e2.sx + (px - e2.rect.x) * e2.kk) / 4, w2 = (e2.sy + (py - e2.rect.y) * e2.kk) / 4;
        const xi = clamp(Math.floor(u), 0, mk.w - 1), yi = clamp(Math.floor(w2), 0, mk.h - 1);
        return mk.a[yi * mk.w + xi] > 40;
      };
      // the furniture on top (drawn last) first
      let top = -1;
      for (let i = built.st.length - 1; i >= 0; i--) {
        const e2 = built.st[i], hit = onItem(e2);
        if (hit) { top = i; v = hit; break; }
      }
      // a person drawn over it wins (their card, roughly their body)
      let best = -1;
      for (const dd of dyns.values()) {
        const e2 = dd.e;
        if (!e2.actor || !dd.mesh.visible || e2.after <= top || dd.mesh.renderOrder < best) continue;
        const hit = onCard(e2.card);
        if (!hit) continue;
        const [fx, fy] = P(...e2.card.at);
        if (e2.figure ? O.figureHit(e2.figure, hit[0] - fx, hit[1] - fy) : Math.abs(hit[0] - fx) < 16 && hit[1] > fy - 80 && hit[1] < fy + 8) {
          best = dd.mesh.renderOrder; v = hit;
          if (e2.figure) v.agentId = e2.figure.id;
        }
      }
    }
    if (!v) {
      // the floor: the level under the point the ray reaches (two rounds settle a step or a terrace)
      let z = 0, x = 0, y = 0;
      for (let i = 0; i < 3; i++) {
        const t = (z * ZK - o.y) / (d.y || -1e-9);
        x = o.x + d.x * t; y = o.z + d.z * t;
        const z2 = K.elAt(x, y);
        if (Math.abs(z2 - z) < 1e-3) break;
        z = z2;
      }
      v = P(x, y, z);
    }
    pickCache = { key, v };
    return v;
  }

  /* ---------------- turning the camera: middle-drag, or Alt + drag ---------------- */
  O.canvas.addEventListener('pointerdown', (e) => {
    if (!api.on || !want || !(e.button === 1 || (e.altKey && (e.button === 0 || e.button === 2)))) return;
    e.preventDefault(); e.stopImmediatePropagation();
    orbit = { x: e.clientX, y: e.clientY, yaw: user.yaw, elev: user.elev, moved: false };
    if (e.button === 0) O.suppressClick = true;
  }, true);
  window.addEventListener('pointermove', (e) => {
    if (!orbit) return;
    const dx = e.clientX - orbit.x, dy = e.clientY - orbit.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) orbit.moved = true;
    user.yaw = clamp(orbit.yaw - dx * 0.25, -40, 40);
    user.elev = clamp(orbit.elev + dy * 0.18, 10, 50);
    O.wake();
  });
  window.addEventListener('pointerup', () => {
    if (!orbit) return;
    orbit = null;
    try { localStorage.setItem(CAM_KEY, JSON.stringify(user)); } catch { /* the angle is only for this visit */ }
  });
  // on a phone: two fingers turn the camera (twist) and tilt it (move up or down together); pinching still zooms
  const touches = new Map();
  let twist = null;
  const two = () => { const [a, b] = [...touches.values()]; return [Math.atan2(b.y - a.y, b.x - a.x), (a.y + b.y) / 2]; };
  O.canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch') return;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size === 2 && api.on && want) { const [ang, mid] = two(); twist = { ang, mid, yaw: user.yaw, elev: user.elev }; }
  });
  window.addEventListener('pointermove', (e) => {
    if (!touches.has(e.pointerId)) return;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!twist || touches.size < 2) return;
    const [ang, mid] = two();
    let da = ang - twist.ang;
    if (da > Math.PI) da -= Math.PI * 2; else if (da < -Math.PI) da += Math.PI * 2;
    user.yaw = clamp(twist.yaw - (da * 180) / Math.PI, -40, 40);
    user.elev = clamp(twist.elev + (mid - twist.mid) * 0.2, 10, 50);
    O.wake();
  });
  const untouch = (e) => {
    touches.delete(e.pointerId);
    if (touches.size < 2 && twist) { twist = null; try { localStorage.setItem(CAM_KEY, JSON.stringify(user)); } catch { /* this visit only */ } }
  };
  window.addEventListener('pointerup', untouch);
  window.addEventListener('pointercancel', untouch);
  O.canvas.addEventListener('auxclick', (e) => {   // a middle double-click puts the camera back
    if (!api.on || e.button !== 1 || e.detail < 2) return;
    user = { yaw: 0, elev: DOWN.elev };
    try { localStorage.removeItem(CAM_KEY); } catch { /* fine */ }
    O.wake();
  });

  const api = {
    on: false, slow: [],   // build steps that took over 10 ms (for checking)
    enter(instant) {
      want = true;
      if (api.on) { go(1, instant ? 0.001 : ENTER_S); return; }
      if (!renderer) setup();
      instantIn = !!instant;
      O.wake();
    },
    leave(instant) {
      want = false;
      if (!api.on) { teardown(); return; }
      if (starting) return;   // the fade-in ends by going back up
      go(0, instant ? 0.001 : LEAVE_S);
    },
    pump, frame, project, pick, drawFx,
    get finish() { return built?.finish ?? finish3(); },
    shapes(type) { return built ? [...built.shapes].filter(([ob]) => !type || ob.type === type).map(([ob, s]) => ({ type: ob.type, x: ob.x, y: ob.y, w: ob.w, d: ob.d, s })) : []; },   // for checking
    busy() { return !!job || (api.on && (m !== mGoal || starting || !!orbit || !!twist || (follow > 0 && follow < 1) || performance.now() < fadeUntil)); },
    get follow() { return followOn; },
    // where it stands, for the "3D did not come on" report
    debug() {
      const gl = renderer && renderer.getContext && renderer.getContext();
      return { want, on: api.on, starting, m: +m.toFixed(3), mGoal, renderer: !!renderer, lost: !!(gl && gl.isContextLost && gl.isContextLost()), maxTex: renderer ? renderer.capabilities.maxTextureSize : 0,
        job: job ? { stage: job.stage, steps: job.steps, ms: Math.round(performance.now() - (job.t0 || 0)) } : null, built: built ? { sig: built.sig, statics: built.st.length } : null,
        sig: sig3(), cv: cv ? { op: cv.style.opacity, w: cv.width, h: cv.height, inDoc: cv.isConnected } : null, c2op: O.canvas.style.opacity, slow: api.slow.slice(-6) };
    },
    setFollow(on) { followOn = !!on; try { localStorage.setItem(FOLLOW_KEY, on ? '1' : '0'); } catch { /* this visit only */ } O.wake(); },
    reset() { user = { yaw: 0, elev: DOWN.elev }; try { localStorage.removeItem(CAM_KEY); } catch { /* fine */ } O.wake(); },
    stats() { return built ? { pages: built.pages.length, page: built.pages.map((p) => `${p.cv.width}x${p.cv.height}`), base: `${built.base.tex.image.width}x${built.base.tex.image.height}`, statics: built.st.length, dyns: dyns.size, calls: renderer.info.render.calls, m } : { building: !!job }; },
  };
  return api;
}
