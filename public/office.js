/* Deskside Office — isometric 2.5D renderer. Everything is vector-drawn in code. */
(function () {
  'use strict';

  /* ================= projection & helpers ================= */

  const HX = 32, HY = 16, ZU = 34;          // half tile width/height, px per height unit
  const WALL_H = 3.0, GLASS_H = 1.55, SLAB = 0.45, TOWER = 1.7, TOWER_DEEP = 5.5;   // TOWER counts for fitting the view, TOWER_DEEP is drawn
  const REDUCED = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const DISPLAY = '"Mitr", "IBM Plex Sans Thai", system-ui, sans-serif';
  const TEXT = '"IBM Plex Sans Thai", system-ui, sans-serif';
  const EMOJI = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
  const LINE = 'rgba(38,30,52,.62)';
  const INK = 'rgba(34,27,46,.92)';
  const EDGE_HI = 'rgba(255,255,255,.14)';

  const P = (x, y, z = 0) => [(x - y) * HX, (x + y) * HY - z * ZU];
  // floors on more than one level (the sunken sakura atrium, the boss's raised mezzanine ...): a tile may carry el, its
  // height in z units. EL_WORLD is the world being drawn; PE() places what stands on the floor (people, the cat, bubbles)
  let EL_WORLD = null;
  // a stair tile (t.ramp) climbs smoothly across its depth, so people walk up and down the steps instead of through them
  const elAt = (x, y) => { const r = EL_WORLD && EL_WORLD.tiles && EL_WORLD.tiles[Math.floor(y)], t = r && r[Math.floor(x)]; if (EL_WORLD && EL_WORLD.ring) return ringEl(EL_WORLD.ring, x, y); if (!t) return 0; if (t.ramp) { const f = y - Math.floor(y), u = t.ramp.dir > 0 ? f : 1 - f; return t.ramp.a + (t.ramp.b - t.ramp.a) * u; } return t.el || 0; };
  const PE = (x, y, z = 0) => P(x, y, z + elAt(x, y));
  // screen (world px) to grid, looking through the level of the floor there: a click on the sunken garden lands on it
  const gridAt = (wx, wy) => {
    let gx = (wx / HX + wy / HY) / 2, gy = (wy / HY - wx / HX) / 2;
    for (let i = 0; i < 2; i++) { const e = elAt(gx, gy); if (!e) break; const y2 = wy + e * ZU; gx = (wx / HX + y2 / HY) / 2; gy = (y2 / HY - wx / HX) / 2; }
    return [gx, gy];
  };
  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  function hash(str) {
    let h = 2166136261;
    str = String(str);
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function seeded(seed) { let s = hash(seed) || 1; return () => ((s = Math.imul(s ^ (s >>> 15), 2246822507) ^ Math.imul(s ^ (s >>> 13), 3266489909)) >>> 0) / 4294967296; }
  function shade(hex, amt) {
    const n = parseInt(hex.slice(1), 16);
    const f = (c) => Math.max(0, Math.min(255, Math.round(amt < 0 ? c * (1 + amt) : c + (255 - c) * amt)));
    return '#' + ((1 << 24) | (f((n >> 16) & 255) << 16) | (f((n >> 8) & 255) << 8) | f(n & 255)).toString(16).slice(1);
  }
  function mix(a, b, t) {
    const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
    const ch = (s) => Math.round(lerp((pa >> s) & 255, (pb >> s) & 255, t));
    return '#' + ((1 << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).slice(1);
  }
  const rgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`; };

  function poly(c, pts, fill, stroke = LINE, lw = 1) {
    c.beginPath();
    c.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
    c.closePath();
    if (fill) { c.fillStyle = fill; c.fill(); }
    if (stroke) { c.strokeStyle = stroke; c.lineWidth = lw; c.stroke(); }
  }
  const quad = (c, a, b, d, e, fill, stroke, lw) => poly(c, [P(...a), P(...b), P(...d), P(...e)], fill, stroke, lw);

  // Painted shading, the anime-background look: side faces fade darker toward the floor, tops brighten toward the
  // back (the windows), and edges are drawn in a deeper shade of the face's own colour instead of one dark ink.
  const isHex = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
  const lineOf = (hex) => rgba(shade(hex, -0.55), 0.6);
  function grad(c, a, b, from, to) { const g = c.createLinearGradient(a[0], a[1], b[0], b[1]); g.addColorStop(0, from); g.addColorStop(1, to); return g; }
  // the 3D view records the boxes and cylinders a piece of furniture is drawn with, to know its real shape (REC_3D)
  let REC_3D = null;
  // a cylinder drawn with plain paths (a planter, the glass pod): tell the 3D view its shape, draws nothing
  const rec3 = (x, y, z, r, h) => { if (REC_3D) REC_3D.push([x - r, y - r, z, 2 * r, 2 * r, h, 1]); };
  // Box with visible top, south (y+d) and east (x+w) faces.
  function box(c, x, y, z, w, d, h, col, stroke = LINE) {
    if (REC_3D) REC_3D.push([x, y, z, w, d, h, 0]);
    const top = col.top || col.base, south = col.south || shade(col.base, -0.12), east = col.east || shade(col.base, -0.26);
    const ink = (f) => (stroke === LINE && isHex(f) ? lineOf(f) : stroke);
    const tall = h > 0.05;
    const fS = tall && isHex(south) ? grad(c, P(x, y + d, z + h), P(x, y + d, z), shade(south, 0.07), shade(south, -0.16)) : south;
    const fE = tall && isHex(east) ? grad(c, P(x + w, y, z + h), P(x + w, y, z), shade(east, 0.06), shade(east, -0.16)) : east;
    const fT = isHex(top) && w * d > 0.2 ? grad(c, P(x + w, y, z + h), P(x, y + d, z + h), shade(top, 0.09), shade(top, -0.05)) : top;
    quad(c, [x, y + d, z], [x + w, y + d, z], [x + w, y + d, z + h], [x, y + d, z + h], fS, ink(south));
    quad(c, [x + w, y, z], [x + w, y + d, z], [x + w, y + d, z + h], [x + w, y, z + h], fE, ink(east));
    quad(c, [x, y, z + h], [x + w, y, z + h], [x + w, y + d, z + h], [x, y + d, z + h], fT, ink(top));
    if (h > 0.02 && col.hi !== false) {
      const a = P(x, y + d, z + h), b = P(x + w, y + d, z + h), e = P(x + w, y, z + h), q = P(x + w, y + d, z);
      c.lineWidth = 1;
      c.strokeStyle = col.hi || EDGE_HI;
      c.beginPath(); c.moveTo(a[0], a[1] + 0.6); c.lineTo(b[0], b[1] + 0.6); c.lineTo(e[0] - 0.6, e[1] + 0.3); c.stroke();
      c.strokeStyle = 'rgba(255,255,255,.06)';
      c.beginPath(); c.moveTo(b[0] - 0.5, b[1] + 1); c.lineTo(q[0] - 0.5, q[1]); c.stroke();
    }
  }
  // soft contact shadow on the floor under a piece of furniture
  function floorShadow(c, x, y, w, d, a = 0.09) {
    quad(c, [x - 0.1, y - 0.02, 0.001], [x + w + 0.26, y - 0.02, 0.001], [x + w + 0.26, y + d + 0.3, 0.001], [x - 0.1, y + d + 0.3, 0.001], `rgba(40,26,14,${a * 0.25})`, null);   // a wide soft halo
    quad(c, [x + 0.04, y + 0.1, 0.003], [x + w + 0.1, y + 0.1, 0.003], [x + w + 0.1, y + d + 0.12, 0.003], [x + 0.04, y + d + 0.12, 0.003], `rgba(40,26,14,${a})`, null);
    quad(c, [x - 0.02, y + 0.04, 0.002], [x + w + 0.16, y + 0.04, 0.002], [x + w + 0.16, y + d + 0.2, 0.002], [x - 0.02, y + d + 0.2, 0.002], `rgba(40,26,14,${a * 0.4})`, null);
  }
  // Map a unit square onto a face. south face: plane y=const; east face: plane x=const.
  const southFace = (x, y, z, w, h) => (u, v) => P(x + u * w, y, z + v * h);
  const eastFace = (x, y, z, d, h) => (u, v) => P(x, y + u * d, z + v * h);
  const clip = (txt, n) => (txt && txt.length > n ? txt.slice(0, n - 1) + '…' : txt || '');
  // Draw text onto an object's face; lines use a 300 x 170 box (y = baseline from the top).
  function faceText(c, F, lines, bh = 170) {
    const o = F(0, 1), ux = F(1, 1), vy = F(0, 0);
    const bw = bh * Math.hypot(ux[0] - o[0], ux[1] - o[1]) / Math.max(1e-6, Math.hypot(vy[0] - o[0], vy[1] - o[1]));
    c.save();
    c.transform((ux[0] - o[0]) / bw, (ux[1] - o[1]) / bw, (vy[0] - o[0]) / bh, (vy[1] - o[1]) / bh, o[0], o[1]);
    for (const l of lines) {
      c.font = `500 ${l.size}px ${DISPLAY}`;
      c.fillStyle = l.color;
      c.textBaseline = 'alphabetic';
      c.textAlign = l.align || 'left';
      c.fillText(l.text, l.align === 'center' ? bw / 2 : l.x || 22, l.y, bw - 30);
    }
    c.textAlign = 'left';
    c.restore();
  }
  function faceRect(c, F, u, v, w, h, fill, stroke = null) {
    poly(c, [F(u, v), F(u + w, v), F(u + w, v + h), F(u, v + h)], fill, stroke);
  }
  // a picture on a screen's face, inside its frame: fills it when the shapes are close, else whole with dark sides (a phone page)
  function facePicture(c, F, img) {
    faceRect(c, F, 0.04, 0.07, 0.92, 0.86, '#0a1222', null);
    const o = F(0.04, 0.93), ux = F(0.96, 0.93), vy = F(0.04, 0.07), bh = 100;
    const bw = bh * Math.hypot(ux[0] - o[0], ux[1] - o[1]) / Math.max(1e-6, Math.hypot(vy[0] - o[0], vy[1] - o[1]));
    const sx = bw / img.width, sy = bh / img.height, k = Math.max(sx, sy) / Math.min(sx, sy) < 1.35 ? Math.max(sx, sy) : Math.min(sx, sy);
    c.save();
    c.transform((ux[0] - o[0]) / bw, (ux[1] - o[1]) / bw, (vy[0] - o[0]) / bh, (vy[1] - o[1]) / bh, o[0], o[1]);
    c.beginPath(); c.rect(0, 0, bw, bh); c.clip();
    c.imageSmoothingQuality = 'high';
    c.drawImage(img, (bw - img.width * k) / 2, (bh - img.height * k) / 2, img.width * k, img.height * k);
    c.restore();
  }
  function cyl(c, x, y, z, r, h, side, top, stroke = LINE) {
    if (REC_3D) REC_3D.push([x - r, y - r, z, 2 * r, 2 * r, h, 1]);
    const [bx, by] = P(x, y, z), [, ty] = P(x, y, z + h);
    const rx = r * HX * 1.41, ry = r * HY * 1.41;
    c.beginPath();
    c.ellipse(bx, by, rx, ry, 0, 0, Math.PI);
    c.lineTo(bx - rx, ty);
    c.ellipse(bx, ty, rx, ry, 0, Math.PI, 0, true);
    c.closePath();
    // rounded side: lit on the left, turning into shadow on the right; edges in the side's own deeper shade
    c.fillStyle = isHex(side) ? grad(c, [bx - rx, by], [bx + rx, by], shade(side, 0.1), shade(side, -0.2)) : side; c.fill();
    if (stroke === LINE && isHex(side)) stroke = lineOf(side);
    if (stroke) { c.strokeStyle = stroke; c.lineWidth = 1; c.stroke(); }
    c.beginPath(); c.ellipse(bx, ty, rx, ry, 0, 0, Math.PI * 2);
    c.fillStyle = top; c.fill();
    if (stroke) c.stroke();
  }
  function floorEllipse(c, x, y, r, fill, z = 0, sy = 1) {
    const [cx, cy] = P(x, y, z);
    c.beginPath(); c.ellipse(cx, cy, r * HX * 1.41, r * HY * 1.41 * sy, 0, 0, Math.PI * 2);
    c.fillStyle = fill; c.fill();
  }
  function rr(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }

  /* ================= people ================= */

  // Outfits give each person a look of their own; without a choice it follows from their colours.
  const OUTFITS = ['tee', 'hoodie', 'shirt', 'plaid', 'blazer', 'sweater'];
  const outfitOf = (look) => (OUTFITS.includes(look.outfit) ? look.outfit : OUTFITS[hash(`${look.shirt}${look.hair}${look.hairStyle || ''}`) % OUTFITS.length]);
  const PANTS = { tee: '#3d5a86', hoodie: '#30343f', shirt: '#a88d6b', plaid: '#3d5a86', blazer: '#2a2c35', sweater: '#5e5246' };
  const SHOES = { tee: 'sneaker', hoodie: 'sneaker', plaid: 'sneaker', shirt: 'leather', blazer: 'leather', sweater: 'dark' };

  // dir: N/S/E/W on the grid. S,E = facing the camera. S,W = facing screen-left.
  // Grown-up proportions: the head is about a fifth of the height, limbs bend at elbow and knee,
  // and a thin soft edge replaces the heavy ink outline. The head, face, hair and headwear are drawn
  // in their own smaller frame (HEAD_K) around the head centre, in head units where its radius is 11.6.
  const HEAD_K = 0.56;
  // the office-wide style: 'chibi' = a short body (squashed to CHIBI_BODY) under a big head (CHIBI_HEAD) with big shiny eyes
  let CHAR_STYLE = 'normal';
  const CHIBI_BODY = 0.68, CHIBI_HEAD = 1.75;
  // 'formal' = real proportions in a tailored suit: a taller body (FORMAL_BODY) under a smaller head (FORMAL_HEAD), about six heads tall;
  // the person's colour shows in one spot only, the tie (or a lapel pin), and the suit is a dark tone picked per person
  const FORMAL_BODY = 1.07, FORMAL_HEAD = 0.74;
  // 'anime' = anime film people: slim and tall (ANIME_SLIM x ANIME_BODY), a fair-sized head (ANIME_HEAD) with big glossy eyes,
  // crisp dark line art, hard-edged cel shadows, a shine ring and a fringe of locks in the hair; an animal look becomes a
  // person with that animal's ears on top (kemonomimi), so the team keeps its cat, panda, bear, fox and bunny
  const ANIME_BODY = 1.1, ANIME_SLIM = 0.93, ANIME_HEAD = 1;
  const EDGE_ANIME = 'rgba(46,24,38,.78)', ANIME_SKIN = '#f8dcca';
  // 'film' = animated-film people: a big soft head, round glossy eyes under real lids, gradient shading and almost no outline
  const FILM_BODY = 0.94, FILM_SLIM = 0.98, FILM_HEAD = 1.3, EDGE_FILM = 'rgba(30,22,34,.2)';
  const STYLES = ['normal', 'chibi', 'formal', 'anime', 'film'];
  // Local 2.5D proportions. The head transform is shared by hair, face, hats
  // and AI layers. The body frame carries clothing, hands and seated poses.
  const DESIGNS_25 = {
    mochi: { width: 2.06, height: 1.21, head: 2.24, lift: 13 },
    ink:   { width: 1.48, height: 1.57, head: 1.14, lift: 0 },
    block: { width: 2.12, height: 1.3, head: 2.04, lift: 10 },
  };
  const design25 = id => Object.hasOwn(DESIGNS_25, id) ? DESIGNS_25[id] : null;
  const designScale25 = figure => figure ? 1 : 0.62;
  let localDesign25 = 'original';
  // robot form (Office.setRobot, "แปลงร่าง"): the same body and poses in ARC-7 armour (design canvas "ตัวละครหุ่นยนต์"), any style;
  // the person's colour becomes the light: the eyes, the core in the chest, the forearms and shins. Switching plays MORPH_DUR seconds
  // of light per person (drawMorph), the form changing half way
  let ROBOT = false;
  const RB = { plate: '#c9ced6', mid: '#7d8591', dark: '#2a2e35' };
  const MORPH_DUR = 1.4;
  // a dark personal colour would make dull lights: lift it toward white
  const glowOf = (hex) => { const n = parseInt(String(hex).slice(1), 16) || 0; const l = (0.3 * (n >> 16) + 0.59 * ((n >> 8) & 255) + 0.11 * (n & 255)) / 255; return l < 0.5 ? mix(hex, '#ffffff', 0.5 - l) : hex; };
  const SUITS = ['#22304d', '#3a414e', '#5c626d', '#1a1d25', '#2b3a35', '#3b302b'];
  const HATS = ['cap', 'beanie', 'bandana'];
  const EDGE_SOFT = 'rgba(28,22,40,.3)';
  // hair or jewellery that reads as a woman's: a blouse and lapel pin instead of a shirt and tie
  const femLook = (look) => ['long', 'bob', 'ponytail', 'bun'].includes(look.hairStyle) || look.neck === 'necklace' || look.extra === 'earrings';
  // animals (look.animal): the person's body and clothes with an animal head; look.skin is the fur
  const ANIMAL = {
    cat: { ears: 'cat', muzzle: '#fbf1e4', inner: '#f5a7b4', whiskers: true },
    bear: { ears: 'round', muzzle: null, inner: null },
    bunny: { ears: 'long', muzzle: '#ffffff', inner: '#f5a7b4' },
    fox: { ears: 'fox', muzzle: '#fbf4ea', inner: '#2a2235', cheeks: '#fbf4ea' },
    dog: { ears: 'dog', muzzle: '#fbefe0', inner: null },
    panda: { ears: 'round', muzzle: '#ffffff', inner: '#26232c', patches: '#26232c', earCol: '#26232c' },
  };
  const ANIMAL_FUR = { cat: '#f0b46e', bear: '#8a5c3a', bunny: '#efe8e1', fox: '#e8743b', dog: '#d9924a', panda: '#f4f1ec' };
  // in the head frame (radius 11.6); the face looks toward +x like a person's
  function drawAnimalHead(c, kind, fur, front, t, o, fillS) {
    const A = ANIMAL[kind], dk = shade(fur, -0.22), earCol = A.earCol || fur;
    const inner = A.inner || shade(fur, 0.35);
    const tri = (pts, col, stroke = true) => { c.beginPath(); c.moveTo(pts[0], pts[1]); c.lineTo(pts[2], pts[3]); c.lineTo(pts[4], pts[5]); c.closePath(); if (stroke) fillS(col); else { c.fillStyle = col; c.fill(); } };
    // ears, behind the skull
    if (A.ears === 'cat' || A.ears === 'dog') {
      const r = A.ears === 'dog' ? 1 : 0;
      tri([-10.5, -4, -8.5 + r, -17, -2, -9.5], earCol); tri([10.5, -4, 8.5 - r, -17, 2, -9.5], earCol);
      tri([-8.6, -6.5, -7.6 + r, -14, -4, -9.6], inner, false); tri([8.6, -6.5, 7.6 - r, -14, 4, -9.6], inner, false);
    } else if (A.ears === 'fox') {
      tri([-11.5, -2, -9.5, -20, -1, -9.5], earCol); tri([11.5, -2, 9.5, -20, 1, -9.5], earCol);
      tri([-10, -15.5, -9.5, -20, -6.8, -16.6], A.inner, false); tri([10, -15.5, 9.5, -20, 6.8, -16.6], A.inner, false);
    } else if (A.ears === 'round') {
      for (const x of [-8, 8]) { c.beginPath(); c.arc(x, -9, 4.4, 0, Math.PI * 2); fillS(earCol); c.beginPath(); c.arc(x, -9, 2.2, 0, Math.PI * 2); c.fillStyle = A.patches ? '#3d3a44' : inner; c.fill(); }
    } else if (A.ears === 'long') {
      for (const [x, rot] of [[-4.2, -0.18], [4.2, 0.18]]) {
        c.beginPath(); c.ellipse(x, -18, 3, 8.6, rot, 0, Math.PI * 2); fillS(earCol);
        c.beginPath(); c.ellipse(x, -17.4, 1.4, 6.2, rot, 0, Math.PI * 2); c.fillStyle = A.inner; c.fill();
      }
    }
    // the skull, the shadow on the far side
    const skull = () => { c.beginPath(); c.ellipse(0, 0, 11.9, 11.3, 0, 0, Math.PI * 2); };
    skull(); fillS(fur);
    c.save(); skull(); c.clip();
    c.fillStyle = rgba(dk, 0.55); c.beginPath(); c.ellipse(front ? -11.5 : 11, 2, 6, 13, 0, 0, Math.PI * 2); c.fill();
    if (A.cheeks && front) { c.beginPath(); c.moveTo(-6, 3); c.quadraticCurveTo(5, 1, 13, 3); c.lineTo(13, 13); c.lineTo(-6, 13); c.closePath(); c.fillStyle = A.cheeks; c.fill(); }
    c.restore();
    if (!front) return;
    const blink = !REDUCED && (Math.floor(t * 10 + (o.seed || 0)) % 37 === 0);
    // panda patches round the eyes
    if (A.patches) for (const [ex, rot] of [[1.6, 0.5], [8.9, -0.4]]) { c.beginPath(); c.ellipse(ex, -0.6, 2.6, 3.4, rot, 0, Math.PI * 2); c.fillStyle = A.patches; c.fill(); }
    // muzzle, nose, mouth
    c.beginPath(); c.ellipse(5.4, 4.6, 5.6, 4, 0, 0, Math.PI * 2); c.fillStyle = A.muzzle || shade(fur, 0.4); c.fill();
    c.beginPath(); c.ellipse(5.6, 2.4, 1.7, 1.15, 0, 0, Math.PI * 2); c.fillStyle = '#3a2a2a'; c.fill();
    c.strokeStyle = '#3a2a2a'; c.lineWidth = 0.7;
    if (o.talking && Math.sin(t * 14) > 0) { c.beginPath(); c.ellipse(5.6, 6.2, 1.3, 1, 0, 0, Math.PI * 2); c.fillStyle = '#6e3a3e'; c.fill(); }
    else { c.beginPath(); c.moveTo(5.6, 3.4); c.lineTo(5.6, 4.9); c.moveTo(3.6, 5.6); c.quadraticCurveTo(4.6, 6.6, 5.6, 4.9); c.quadraticCurveTo(6.6, 6.6, 7.6, 5.6); c.stroke(); }
    if (A.whiskers) { c.strokeStyle = 'rgba(60,40,40,.5)'; c.lineWidth = 0.45; c.beginPath(); for (const y of [4, 5.4]) { c.moveTo(10, y); c.lineTo(13.5, y - 0.6 + (y - 4) * 0.6); c.moveTo(1, y); c.lineTo(-2, y - 0.6 + (y - 4) * 0.6); } c.stroke(); }
    // eyes: round and shiny
    for (const ex of [1.6, 8.9]) {
      if (blink) { c.strokeStyle = '#2a2235'; c.lineWidth = 0.8; c.beginPath(); c.moveTo(ex - 1.3, -0.8); c.quadraticCurveTo(ex, 0, ex + 1.3, -0.8); c.stroke(); continue; }
      c.beginPath(); c.ellipse(ex, -1, 1.45, 1.85, 0, 0, Math.PI * 2); c.fillStyle = A.patches ? '#f4f1ec' : '#2a2235'; c.fill();
      if (A.patches) { c.beginPath(); c.arc(ex + 0.2, -0.9, 0.9, 0, Math.PI * 2); c.fillStyle = '#2a2235'; c.fill(); }
      c.beginPath(); c.arc(ex + 0.5, -1.6, 0.55, 0, Math.PI * 2); c.fillStyle = '#ffffff'; c.fill();
    }
    c.fillStyle = 'rgba(255,143,143,.32)';
    for (const ex of [-0.8, 11]) { c.beginPath(); c.ellipse(ex, 3.4, 1.9, 1.1, 0, 0, Math.PI * 2); c.fill(); }
  }
  const EDGE = 'rgba(28,22,40,.5)';
  /* a costume the AI drew (look.art, server cleanArt): SVG path data as vector shapes in the head frame (head, headBack) or
     the body frame (body, back: origin at the middle of the shoulders); a shape can be for the front or the back view only */
  const ART_PATHS = new Map();
  function drawArt(c, list, front) {
    if (!Array.isArray(list) || !list.length || typeof Path2D === 'undefined') return;
    const a0 = c.globalAlpha;
    for (const s of list) {
      if (s.view && (s.view === 'front') !== front) continue;
      let p = ART_PATHS.get(s.d);
      if (!p) { try { p = new Path2D(s.d); } catch { continue; } if (ART_PATHS.size > 4000) ART_PATHS.clear(); ART_PATHS.set(s.d, p); }
      c.globalAlpha = a0 * (s.o ?? 1);
      if (s.fill) { c.fillStyle = s.fill; c.fill(p); }
      if (s.stroke) { c.strokeStyle = s.stroke; c.lineWidth = s.w || 0.6; c.stroke(p); }
    }
    c.globalAlpha = a0;
  }
  // your face (look.photo): the picture from /faces, loaded once; when it arrives the office and the app draw again (PHOTO.subs)
  const PHOTO = { img: new Map(), subs: new Set() };
  // a short key for a look's AI costume and photo, for the redraw keys (a new costume, or the photo finished loading)
  const ART_KEYS = new WeakMap();
  let artSeq = 0;
  function artLookKey(l) {
    let k = '';
    if (l.art && typeof l.art === 'object') { if (!ART_KEYS.has(l.art)) ART_KEYS.set(l.art, ++artSeq); k += 'A' + ART_KEYS.get(l.art); }
    if (l.photo) { const im = PHOTO.img.get(l.photo); k += 'P' + l.photo + (im && im.complete && im.naturalWidth ? 1 : 0); }
    return k;
  }
  function facePic(id) {
    let im = PHOTO.img.get(id);
    if (!im) {
      if (typeof Image === 'undefined') return null;
      im = new Image();
      im.onload = () => { for (const f of PHOTO.subs) { try { f(id); } catch { /* one listener */ } } };
      im.src = `/faces/${encodeURIComponent(id)}.jpg`;
      PHOTO.img.set(id, im);
    }
    return im.complete && im.naturalWidth ? im : null;
  }
  /* the costume kit's headwear (look.art.kit, server cleanKit), in the head frame of every style: a circle of r 11.6 at the
     origin, the face toward +x in the front view. stage 'back' goes before the head (front view: the inside of a hood),
     'over' after the finished head. headPath clips to the drawn skull; photo: your face is shown, so no mask over it */
  const KIT_INK = 'rgba(16,10,30,.22)', KIT_LIT = 'rgba(255,255,255,.16)', KIT_BULK = 1.2;
  // the hood: cloth that follows the skull a little off it, folds over the brow, falls straight to the shoulders and opens
  // round the face in a pointed oval that crosses under the chin (not a ball round the head). Head frame; front view the
  // face is toward +x, so the opening sits forward; with your photo (looking straight out) it is in the middle
  function hoodPaths(front, photo) {
    const outer = () => {
      c0.beginPath();
      if (front && !photo) {
        c0.moveTo(12.6, -6);
        c0.bezierCurveTo(12.2, -11.6, 7, -13.8, 0.8, -13.7);         // over the crown, close to the skull
        c0.bezierCurveTo(-7, -13.6, -13.4, -9.4, -13.6, -1.6);       // the back of the head
        c0.bezierCurveTo(-13.8, 4, -12.6, 8.6, -11.4, 11.6);         // in at the nape
        c0.quadraticCurveTo(-14.6, 14.6, -14.8, 17.8);               // out onto the shoulder
        c0.quadraticCurveTo(-8, 20.6, 1, 20.4); c0.quadraticCurveTo(10.6, 20.2, 14.6, 17);   // the cowl on the chest
        c0.quadraticCurveTo(14.4, 14, 12.6, 12);
        c0.bezierCurveTo(14.2, 6, 14, -1, 12.6, -6);                  // the near edge past the face
      } else {
        c0.moveTo(0, -13.6);
        c0.bezierCurveTo(8, -13.6, 13.6, -9, 13.8, -1.6); c0.bezierCurveTo(14, 4, 12.8, 8.6, 11.6, 11.6); c0.quadraticCurveTo(14.8, 14.6, 15, 17.8);
        c0.quadraticCurveTo(8, 21, 0, 21); c0.quadraticCurveTo(-8, 21, -15, 17.8);
        c0.quadraticCurveTo(-14.8, 14.6, -11.6, 11.6); c0.bezierCurveTo(-12.8, 8.6, -14, 4, -13.8, -1.6); c0.bezierCurveTo(-13.6, -9, -8, -13.6, 0, -13.6);
      }
      c0.closePath();
    };
    const opening = () => {
      if (front && !photo) { c0.moveTo(-0.6, -4.6); c0.bezierCurveTo(0.6, -8.8, 9.6, -9.6, 12.6, -5.6); c0.bezierCurveTo(13, 1, 12.8, 9, 7.4, 13.8); c0.quadraticCurveTo(5.4, 15.2, 3.2, 14); c0.bezierCurveTo(-1.4, 10.4, -2.6, 2, -0.6, -4.6); }
      else { c0.moveTo(-10.4, -3.6); c0.bezierCurveTo(-9, -10.6, 9, -10.6, 10.4, -3.6); c0.bezierCurveTo(11.4, 3, 10.4, 10, 3.6, 14.6); c0.quadraticCurveTo(0, 16.4, -3.6, 14.6); c0.bezierCurveTo(-10.4, 10, -11.4, 3, -10.4, -3.6); }
      c0.closePath();
    };
    return { outer, opening };
  }
  let c0 = null;   // the canvas hoodPaths draws on (set by drawKitHead)
  function drawHood(c, h, front, stage, fillS, edge, photo, part = 'all') {
    if (part === 'all') { drawHood0(c, h, front, stage, fillS, edge, photo); return; }
    // the line between them follows the crease at the nape (and under the chin, from the front)
    c.save(); c.beginPath(); c.moveTo(-40, 11);
    if (front && !photo) { c.lineTo(-11.4, 11.6); c.quadraticCurveTo(-6, 15.4, -1, 15.6); c.quadraticCurveTo(6, 17.4, 16, 15.4); c.lineTo(40, 15); }
    else { c.lineTo(-11.6, 11.6); c.quadraticCurveTo(0, 15.6, 11.6, 11.6); c.lineTo(40, 11); }
    const y = part === 'upper' ? -40 : 40;
    c.lineTo(40, y); c.lineTo(-40, y); c.closePath(); c.clip();
    drawHood0(c, h, front, stage, fillS, edge, photo);
    c.restore();
  }
  function drawHood0(c, h, front, stage, fillS, edge, photo) {
    c0 = c;
    const { outer, opening } = hoodPaths(front, photo), col = h.color, lin = h.lining || shade(col, -0.45);
    if (stage === 'back') { outer(); c.fillStyle = lin; c.fill(); return; }   // the inside, seen round the face
    const ring = () => { outer(); if (front) opening(); };   // filled and clipped even-odd: a ring round the face
    if (h.point) {   // a soft tip at the crown
      c.beginPath();
      if (front && !photo) { c.moveTo(-8.6, -11.6); c.quadraticCurveTo(-13.6, -16.4, -13.4, -20.4); c.quadraticCurveTo(-6.4, -17.6, -1, -14.4); }
      else { c.moveTo(-5.2, -13.6); c.quadraticCurveTo(-1.2, -17.2, 0.4, -21.4); c.quadraticCurveTo(2.2, -17, 5.2, -13.6); }
      c.closePath(); fillS(col);
    }
    ring(); c.fillStyle = col; c.fill('evenodd'); edge();
    // folds, the side away from the light, the crown catching it
    c.save(); ring(); c.clip('evenodd');
    c.fillStyle = KIT_INK; c.beginPath(); c.ellipse(front && !photo ? -13.4 : 12.6, 6, 6.4, 19, 0, 0, Math.PI * 2); c.fill();
    if (front && photo) { c.beginPath(); c.ellipse(-12.6, 6, 6.4, 19, 0, 0, Math.PI * 2); c.fill(); }
    c.fillStyle = KIT_LIT; c.beginPath(); c.ellipse(front && !photo ? 3.6 : -3, -11.8, 6.4, 2.2, front ? 0.14 : -0.1, 0, Math.PI * 2); c.fill();
    c.strokeStyle = KIT_INK; c.lineWidth = 0.9; c.beginPath();
    if (front && !photo) {
      c.moveTo(-5.6, -13); c.quadraticCurveTo(-11, -2, -12.6, 17.4);    // down the back
      c.moveTo(-11.4, 11.6); c.quadraticCurveTo(-6, 15.4, -1.6, 14.8);    // the crease at the nape
      c.moveTo(-1.8, -3.6); c.quadraticCurveTo(-4.8, 8, -3.4, 21);       // beside the near cheek
      c.moveTo(-2, 8.6); c.quadraticCurveTo(5, 17.8, 15, 15.6);          // the cloth crossing under the chin
      c.moveTo(13.2, 0); c.quadraticCurveTo(13.8, 8, 12.4, 12);
    } else if (front) {
      for (const s of [-1, 1]) { c.moveTo(s * 5, -13); c.quadraticCurveTo(s * 12, 0, s * 12.6, 19); c.moveTo(s * 9.6, 4); c.quadraticCurveTo(s * 8, 15, s * 5, 21); }
      c.moveTo(-9, 12); c.quadraticCurveTo(0, 19.6, 9, 12);
    } else {
      c.moveTo(0, -14.4); c.quadraticCurveTo(0.8, 2, 0, 15);                // the seam up the back
      for (const s of [-1, 1]) { c.moveTo(s * 7.6, -11); c.quadraticCurveTo(s * 12.4, 3, s * 12.8, 19.6); }
      c.moveTo(-11.6, 11.6); c.quadraticCurveTo(0, 15.6, 11.6, 11.6);       // the crease at the nape
    }
    c.stroke();
    c.restore();
    if (!front) return;
    // the brow folds over the face and shades it; the rim of the opening catches the light
    c.save(); c.beginPath(); opening(); c.clip();
    c.beginPath(); opening(); c.strokeStyle = 'rgba(16,10,30,.3)'; c.lineWidth = 3.6; c.stroke();
    c.beginPath();
    if (!photo) { c.moveTo(-0.6, -4.6); c.bezierCurveTo(0.6, -8.8, 9.6, -9.6, 12.6, -5.6); } else { c.moveTo(-10.4, -3.6); c.bezierCurveTo(-9, -10.6, 9, -10.6, 10.4, -3.6); }
    c.strokeStyle = 'rgba(16,10,30,.34)'; c.lineWidth = 6.4; c.stroke();
    c.restore();
    c.beginPath(); opening(); c.strokeStyle = shade(col, 0.14); c.lineWidth = 1.3; c.stroke();
    c.beginPath(); opening(); edge();
  }
  function drawKitHead(c, kit, front, stage, fillS, edge, headPath, photo, split = false) {
    const h = kit.hood, m = kit.mask, hl = kit.helmet;
    if (stage === 'back') {
      // the hood from inside, behind the head: the dark lining around the face, and the cowl on the shoulders
      if (h) drawHood(c, h, front, 'back', fillS, edge, photo, split ? 'upper' : 'all');
      return;
    }
    // a mask on the face (front view), under any hood or helmet
    if (m && front && !photo) {
      const dk = shade(m.color, -0.28);
      c.save(); headPath(); c.clip();
      c.beginPath();
      if (m.style === 'half') { c.moveTo(-3.2, 2.4); c.quadraticCurveTo(5, 1.2, 14, 2); c.lineTo(14, 15); c.lineTo(-3.2, 15); c.closePath(); }
      else if (m.style === 'eyes') { c.moveTo(-0.8, -3.9); c.quadraticCurveTo(6, -5.2, 12.6, -3.8); c.lineTo(12.3, 1.9); c.quadraticCurveTo(9.6, 2.9, 5.6, 1.4); c.quadraticCurveTo(2, 2.9, -0.5, 1.9); c.closePath(); }
      else { c.moveTo(-0.6, -13); c.bezierCurveTo(-3.3, -6, -3.6, 4, 0.4, 14); c.lineTo(15, 14); c.lineTo(15, -13); c.closePath(); }
      c.fillStyle = m.color; c.fill(); edge();
      if (m.style === 'full') {
        c.fillStyle = KIT_LIT; c.beginPath(); c.ellipse(6, -7.4, 5.4, 2.6, -0.08, 0, Math.PI * 2); c.fill();          // the brow catching the light
        c.fillStyle = KIT_INK; c.beginPath(); c.moveTo(-0.6, -13); c.bezierCurveTo(-3.3, -6, -3.6, 4, 0.4, 14); c.lineTo(3, 14); c.bezierCurveTo(0.4, 5, 0.6, -6, 2.4, -13); c.closePath(); c.fill();   // the far cheek
        c.strokeStyle = dk; c.lineWidth = 0.7; c.beginPath(); c.moveTo(6.3, -2.2); c.lineTo(7.3, 3.4); c.lineTo(5.6, 3.9); c.stroke();   // the nose ridge
        c.beginPath(); for (const y of [6.4, 8]) { c.moveTo(3.4, y); c.lineTo(8.2, y - 0.2); } c.stroke();                                   // a grille at the mouth
      }
      if (m.style !== 'half') {
        c.fillStyle = m.eyes || '#16131a';
        for (const [x, w] of [[1.2, 3.4], [6.6, 3.6]]) { c.beginPath(); c.moveTo(x, -1); c.lineTo(x + w, -1.4); c.lineTo(x + w - 0.3, 0.7); c.lineTo(x + 0.2, 0.8); c.closePath(); c.fill(); }
      } else { c.strokeStyle = dk; c.lineWidth = 0.6; c.beginPath(); for (const x of [4.5, 6.6, 8.7]) { c.moveTo(x, 5); c.lineTo(x, 9.4); } c.stroke(); }
      c.restore();
    }
    if (m && !front && !h && !hl) {   // the strap round the back of the head
      c.save(); headPath(); c.clip(); c.fillStyle = shade(m.color, -0.3); c.fillRect(-14, m.style === 'half' ? 3 : -2.2, 28, 2.2); c.restore();
    }
    if (hl) {
      const dk = shade(hl.color, -0.3);
      c.beginPath();
      if (front) {
        // over the skull down to the brow, a guard over the ear and the back of the neck
        c.moveTo(13, -3.4); c.bezierCurveTo(12.8, -11.4, 6, -13.9, -0.6, -13.7); c.bezierCurveTo(-8.4, -13.5, -13.7, -8.2, -13.6, -1);
        c.lineTo(-13.1, 9); c.quadraticCurveTo(-10, 11.6, -6.2, 10.6); c.lineTo(-4.4, 2.4); c.quadraticCurveTo(-3, -3, 1, -3.8); c.closePath();
      } else { c.moveTo(-13.6, -1); c.bezierCurveTo(-13.6, -10, -7, -13.8, 0, -13.8); c.bezierCurveTo(7, -13.8, 13.6, -10, 13.6, -1); c.lineTo(13.1, 9); c.quadraticCurveTo(0, 12.4, -13.1, 9); c.closePath(); }
      fillS(hl.color);
      c.save(); c.clip();
      c.fillStyle = KIT_INK; c.beginPath(); c.ellipse(front ? -11 : 11, 2, 6.4, 16, 0, 0, Math.PI * 2); c.fill();
      c.fillStyle = KIT_LIT; c.beginPath(); c.ellipse(front ? 4 : -3, -9, 5.6, 2.4, -0.15, 0, Math.PI * 2); c.fill();
      c.restore();
      if (front) { c.strokeStyle = dk; c.lineWidth = 1.2; c.beginPath(); c.moveTo(1, -3.8); c.lineTo(13, -3.4); c.stroke(); }
      if (hl.visor && front) {
        c.beginPath(); c.moveTo(0.8, -3.6); c.lineTo(13.1, -3.3); c.lineTo(12.5, 2.6); c.quadraticCurveTo(6, 3.4, 1.4, 2.8); c.quadraticCurveTo(-0.2, -0.4, 0.8, -3.6); c.closePath(); fillS(hl.visor);
        c.strokeStyle = 'rgba(255,255,255,.35)'; c.lineWidth = 0.6; c.beginPath(); c.moveTo(2.2, -2.3); c.lineTo(11.8, -2.2); c.stroke();
      }
      if (hl.crest) {
        c.lineCap = 'round'; c.beginPath();
        if (front) { c.moveTo(-11.2, -7.6); c.quadraticCurveTo(-3, -17.4, 7.4, -12.6); } else { c.moveTo(0, -16.2); c.lineTo(0, -4); }
        c.strokeStyle = 'rgba(28,22,40,.85)'; c.lineWidth = 3.8; c.stroke(); c.strokeStyle = hl.crest; c.lineWidth = 2.6; c.stroke();
      }
    }
    if (h) drawHood(c, h, front, 'over', fillS, edge, photo, split ? 'upper' : 'all');
  }
  function drawPerson(c, px, py, look, dir, pose, t, o = {}) {
    const front = dir === 'S' || dir === 'E' || o.deskProfile;
    const flip = dir === 'S' || dir === 'W';
    const design = o.design;
    const block = design === DESIGNS_25.block, mochi = design === DESIGNS_25.mochi;
    const formal = CHAR_STYLE === 'formal' && !o.robe;
    const robot = !o.robe && (o.robot ?? ROBOT);
    const suited = formal && !robot;      // formal proportions stay for a robot, the suit does not
    const anime = design ? design === DESIGNS_25.ink : CHAR_STYLE === 'anime' && !o.robe;
    const film = design ? mochi : CHAR_STYLE === 'film' && !o.robe && !robot;
    const kemono = anime && look.animal && ANIMAL[look.animal] ? look.animal : null;
    if (!design && formal && HATS.includes(look.acc)) look = { ...look, acc: 'none' };
    const art = !robot && !o.robe && look.art && typeof look.art === 'object' ? look.art : null;
    const kit = art && art.kit && typeof art.kit === 'object' ? art.kit : null;
    const noHair = !!(art && (art.hideHair || kit && (kit.hood || kit.helmet))), noFace = !!(art && (art.hideFace || kit && kit.mask && kit.mask.style === 'full'));
    const skin = robot ? RB.mid : kemono ? ANIME_SKIN : look.skin, hair = look.hair, shirt = robot ? glowOf(look.shirt) : look.shirt;
    const outfit = robot ? 'armor' : suited ? 'suit' : outfitOf(look);
    const fem = suited && femLook(look);
    // formal: the jacket is a dark suit tone tinted a little toward the person's colour; the shirt underneath is white
    const suit = suited ? (/^#[0-9a-f]{6}$/i.test(look.suit || '') ? look.suit : mix(SUITS[hash(`${look.shirt}${look.hair}${look.skin}`) % SUITS.length], shirt, 0.1)) : null;
    const iris = /^#[0-9a-f]{6}$/i.test(look.eyes || '') ? look.eyes : null;
    const top = robot ? RB.plate : suited ? suit : shirt, topDk = shade(top, -0.2);
    const pants = robot ? RB.plate : o.pants || (art && art.pants) || (suited ? shade(suit, -0.06) : PANTS[outfit]), shoeKind = robot ? 'dark' : suited ? 'leather' : SHOES[outfit];
    const shoe = robot ? RB.dark : art && art.shoe ? art.shoe : kit && kit.boots ? shade(kit.boots.color, -0.1) : o.robe ? '#9a6a3c' : suited ? '#18171c' : shoeKind === 'sneaker' ? '#e8e9ec' : shoeKind === 'leather' ? '#3f2c20' : '#24212d';
    const hairDk = shade(hair, -0.28), hairHi = shade(hair, 0.22), shirtDk = shade(shirt, -0.2);
    const skinDk = shade(skin, -0.14), pantsDk = robot ? RB.mid : shade(pants, -0.22);
    const glowA = robot ? (o.typing ? 0.78 + Math.sin(t * 9) * 0.22 : 0.92) : 1;   // the lights flicker while the AI works
    const running = pose === 'run';
    const walking = pose === 'walk' || running;
    const seated = pose === 'sit';
    const phase = t * (running ? 12 : 8);
    const swing = walking ? Math.sin(phase) : 0;
    const breath = REDUCED || walking || o.still ? 0 : Math.sin(t * 2.2) * 0.3;
    const bob = walking ? Math.abs(Math.sin(phase)) * (running ? -3 : -1.2) : 0;

    c.save();
    c.translate(px, py);
    c.scale(1.14, 1.14);
    if (!o.noShadow) { if (film) { c.fillStyle = 'rgba(25,20,30,.09)'; c.beginPath(); c.ellipse(1, 0.4, 13, 5.4, 0, 0, Math.PI * 2); c.fill(); } c.fillStyle = film ? 'rgba(25,20,30,.2)' : 'rgba(25,20,40,.16)'; c.beginPath(); c.ellipse(0, 0, film ? 8.2 : 9.5, film ? 3.2 : 3.9, 0, 0, Math.PI * 2); c.fill(); }
    if (o.ring && !o.noShadow) { c.strokeStyle = o.ring; c.lineWidth = 2; c.beginPath(); c.ellipse(0, 0, 12.5, 5.6, 0, 0, Math.PI * 2); c.stroke(); }
    if (flip) c.scale(-1, 1);
    c.translate(0, bob);
    if (running) c.transform(1, 0, -0.16, 1, 0, 0);   // lean into the run (local +x is the way they face), pivoting at the feet
    const chibi = !design && CHAR_STYLE === 'chibi';
    if (design) {
      // Keep the same footprint as the original small and Foundry actors.
      const k = designScale25(o.figure);
      c.scale(k * design.width, k * design.height);
    } else if (chibi) { if (pose === 'sit') c.translate(0, -5); c.scale(1, CHIBI_BODY); }
    else if (formal) c.scale(1, FORMAL_BODY);
    else if (anime) c.scale(ANIME_SLIM, ANIME_BODY);
    else if (film) c.scale(o.figure ? FIGURE_W : FILM_SLIM, o.figure ? FIGURE_H : FILM_BODY);
    // a costume (hood, cape, armour) makes the head read wider than the shoulders: a broader build under it, the head unchanged
    const bulk = kit && (kit.hood || kit.cape || kit.chest || kit.pads) ? KIT_BULK : 1;
    if (bulk !== 1) c.scale(bulk, 1);
    c.lineJoin = 'round'; c.lineCap = 'round';
    const EG = design ? (block ? '#241f3b' : mochi ? '#442436' : '#35202d') : o.figure ? (o.pixel ? '#361c35' : 'rgba(48,22,31,.48)') : film ? EDGE_FILM : anime ? EDGE_ANIME : formal ? EDGE_SOFT : EDGE;
    const edge = (w = mochi ? 0.95 : film ? 0.5 : anime ? 0.65 : 0.8) => { c.strokeStyle = EG; c.lineWidth = w; c.stroke(); };
    const fillS = (col) => { c.fillStyle = col; c.fill(); edge(); };
    // a limb: a soft edge, then the colour on top, along a polyline
    const limb = (pts, w, col) => {
      if (block) { c.save(); c.lineCap = 'square'; c.lineJoin = 'bevel'; }
      const path = () => { c.beginPath(); c.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]); };
      path(); c.strokeStyle = EG; c.lineWidth = w + (film ? 0.7 : 1.3); c.stroke();
      path(); c.strokeStyle = col; c.lineWidth = w; c.stroke();
      if (block) { c.translate(-w * 0.28, 0); path(); c.strokeStyle = 'rgba(255,255,255,.22)'; c.lineWidth = w * 0.28; c.stroke(); c.restore(); }
      if (film) { c.save(); c.translate(-w * 0.17, -0.1); path(); c.strokeStyle = 'rgba(255,255,255,.15)'; c.lineWidth = w * 0.3; c.stroke(); c.restore(); }   // a tube of cloth: lit along one side
    };
    const shoeAt = (x, y, up = 0) => {
      if ((mochi || block) && !kit?.boots) {
        const base = y - up + 1.6;
        rr(c, x - 3.6, base - 5.5, 7.2, 5.5, block ? 0.4 : 2); fillS(shoe);
        c.fillStyle = '#fff3da'; c.fillRect(x - 3, base - 1.5, 6, 1);
        c.fillStyle = shirt; c.fillRect(x - 2.3, base - 4.8, 3.4, 1.9);
        return;
      }
      c.beginPath(); c.ellipse(x, y - up, 3.2, 1.6, 0, 0, Math.PI * 2); fillS(shoe);
      c.fillStyle = shoeKind === 'sneaker' ? 'rgba(0,0,0,.14)' : 'rgba(0,0,0,.3)'; c.fillRect(x - 2.9, y - up + 0.5, 5.8, 0.8);   // sole
      if (suited) { c.beginPath(); c.ellipse(x + 0.6, y - up - 0.6, 1.3, 0.45, -0.15, 0, Math.PI * 2); c.fillStyle = 'rgba(255,255,255,.28)'; c.fill(); }   // polished leather
    };
    // a leg: hip, knee, foot; a robot's shin is darker metal with a plate, a knee cap and a light
    const along = (a, b, f) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
    const leg = (pts, w, col) => {
      if (design) w += anime ? 1.4 : 0.85;
      limb(pts, w, col);
      if ((mochi || block) && !kit?.boots && !seated) {
        const [, knee, foot] = pts;
        const [x, y] = along(knee, foot, 0.64);
        c.save(); c.translate(x, y); c.rotate(Math.atan2(knee[0] - foot[0], foot[1] - knee[1]));
        c.fillStyle = shade(col, 0.18); c.fillRect(-w / 2, -1.2, w, 2.4); c.restore();
      }
      if (kit && kit.boots) { const [, k, f] = pts; limb([along(k, f, 0.4), f], w + 0.5, col === pantsDk ? shade(kit.boots.color, -0.22) : kit.boots.color); }
      if (!robot) return;
      const [, k, f] = pts, dk = col === pantsDk;
      limb([k, f], w - 0.5, dk ? shade(RB.mid, -0.2) : RB.mid);
      limb([along(k, f, 0.18), along(k, f, 0.68)], w - 1.9, dk ? shade(RB.plate, -0.2) : RB.plate);
      c.beginPath(); c.arc(k[0], k[1], 1.9, 0, Math.PI * 2); fillS(dk ? shade(RB.plate, -0.15) : RB.plate);
      if (!dk) { const g = along(k, f, 0.78); c.beginPath(); c.arc(g[0], g[1], 0.7, 0, Math.PI * 2); c.fillStyle = rgba(shirt, glowA); c.fill(); }
    };

    // torso placement: standing 0; seated, the hips rest on the seat (chairs and sofas are ~15 units high)
    const by = (seated ? 10 : 0) + breath;
    const T = by - 43, W = by - 25;           // shoulder line and waist
    const eyewear = look.eyewear && look.eyewear !== 'none' ? look.eyewear : look.acc === 'glasses' ? 'glasses' : 'none';
    const neckwear = look.neck || 'none', extra = robot ? 'none' : look.extra || 'none';
    const accent = ACCENTS[hash(`${look.shirt}${look.hair}`) % ACCENTS.length];
    const packCol = shade(accent, -0.1);
    // the AI's "back" layer (a cape, wings): behind the body from the front, over it from behind (drawn after the arms then);
    // seated, a cape folds onto the seat
    const artBack = () => { if (!art || !art.back) return; c.save(); c.translate(0, T); if (seated) c.scale(1, 0.62); drawArt(c, art.back, front); c.restore(); };
    // ---- the costume kit's body pieces (look.art.kit): a cape from the shoulders, armour and a belt on the torso, pads,
    // a cape's drape and clasps over the arms; in this body's own frame, so they fit every style and move with it ----
    const kitCape = () => {
      const k = kit && kit.cape;
      if (!k) return;
      const L = k.length === 'short' ? 25 : 41.6, lin = k.lining || shade(k.color, -0.4);
      const tr = (front ? -1 : 1) * (running ? 6 : walking ? 2.2 + Math.abs(swing) * 1.4 : 0);   // it trails as they move
      c.save(); c.translate(0, T); if (seated) c.scale(1, 0.62);
      const side = (s) => { c.moveTo(s * 7.8, 0.4); c.bezierCurveTo(s * 10.6, 12, s * 12.6 + tr * 0.6, L - 12, s * 12.8 + tr, L); };
      const outline = () => { c.beginPath(); c.moveTo(-7.8, 0.4); c.bezierCurveTo(-10.6, 12, -12.6 + tr * 0.6, L - 12, -12.8 + tr, L); c.quadraticCurveTo(tr, L + 1.8, 12.8 + tr, L); c.bezierCurveTo(12.6 + tr * 0.6, L - 12, 10.6, 12, 7.8, 0.4); c.quadraticCurveTo(0, front ? 0.4 : -2.2, -7.8, 0.4); c.closePath(); };   // over the shoulders from behind
      outline(); c.fillStyle = front ? lin : k.color; c.fill();
      c.save(); outline(); c.clip();
      if (front) {   // from the front: the lining, the outer cloth turning round both edges
        c.strokeStyle = k.color; c.lineWidth = 3.6; c.beginPath(); side(-1); side(1); c.stroke();
        c.strokeStyle = KIT_INK; c.lineWidth = 0.9; c.beginPath(); for (const x of [-4, 4]) { c.moveTo(x * 0.8, 6); c.quadraticCurveTo(x * 1.1 + tr * 0.4, L * 0.6, x * 1.25 + tr, L); } c.stroke();
      } else {
        c.fillStyle = KIT_INK; c.beginPath(); c.ellipse(10 + tr, L * 0.55, 6, L * 0.62, 0, 0, Math.PI * 2); c.fill();
        c.strokeStyle = KIT_INK; c.lineWidth = 0.9; c.beginPath(); for (const x of [-4.5, 0.5, 5]) { c.moveTo(x * 0.6, 4); c.quadraticCurveTo(x + tr * 0.4, L * 0.6, x * 1.3 + tr, L + 0.6); } c.stroke();
        c.fillStyle = KIT_LIT; c.fillRect(-9, 0, 18, 2.2);
      }
      c.restore();
      outline(); edge();
      c.restore();
    };
    const kitEmblem = (k, x, y, col) => {
      c.beginPath();
      if (k === 'circle') c.arc(x, y, 2.2, 0, Math.PI * 2);
      else if (k === 'star') { for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 1.1 : 2.6; c[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * r, y + Math.sin(a) * r); } c.closePath(); }
      else if (k === 'bolt') { c.moveTo(x + 0.8, y - 3); c.lineTo(x - 1.6, y + 0.4); c.lineTo(x, y + 0.4); c.lineTo(x - 0.8, y + 3); c.lineTo(x + 1.8, y - 0.6); c.lineTo(x + 0.2, y - 0.6); c.closePath(); }
      else { c.moveTo(x, y - 2.8); c.lineTo(x + 2, y); c.lineTo(x, y + 2.8); c.lineTo(x - 2, y); c.closePath(); }
      c.fillStyle = col; c.fill(); edge(0.5);
    };
    const kitBody = () => {
      const ch = kit.chest, bt = kit.belt;
      if (ch) {
        const col = ch.color;
        if (ch.style === 'tunic' && !seated) {   // the skirt over the thighs
          const sw = swing * 0.8;
          c.beginPath(); c.moveTo(-6.6, W - 0.6); c.lineTo(-8.2 + sw, W + 9.4); c.quadraticCurveTo(sw, W + 11, 8.2 + sw, W + 9.4); c.lineTo(6.6, W - 0.6); c.closePath(); fillS(shade(col, -0.06));
          c.strokeStyle = KIT_INK; c.lineWidth = 0.8; c.beginPath(); for (const x of [-3, 0.6, 4]) { c.moveTo(x, W + 1); c.lineTo(x * 1.2 + sw, W + 9.8); } c.stroke();
          if (ch.trim) { c.strokeStyle = ch.trim; c.lineWidth = 1.1; c.beginPath(); c.moveTo(-8 + sw, W + 8.8); c.quadraticCurveTo(sw, W + 10.4, 8 + sw, W + 8.8); c.stroke(); }
        }
        c.save(); torso(); c.clip();
        c.fillStyle = col;
        if (ch.style === 'vest' && front) { c.fillRect(-9, T - 2, 8.2, W - T + 5); c.fillRect(2.6, T - 2, 7, W - T + 5); }
        else c.fillRect(-9, T - 2, 18, W - T + 5);
        c.fillStyle = KIT_INK; c.fillRect(front ? -9 : 3.6, T - 2, 5.4, W - T + 5);     // the far side
        c.fillStyle = KIT_LIT; c.fillRect(-9, T - 0.4, 18, 2.6);                         // the lit top of the chest
        c.strokeStyle = KIT_INK; c.lineWidth = 0.8; c.beginPath();
        if (ch.style === 'plate') { c.moveTo(-8, T + 9.6); c.quadraticCurveTo(0.6, T + 11.4, 8, T + 9.6); c.moveTo(-8, T + 13.4); c.quadraticCurveTo(0.6, T + 15, 8, T + 13.4); if (front) { c.moveTo(0.8, T + 1); c.lineTo(0.8, T + 9.4); } }
        else if (ch.style === 'vest' && front) { c.moveTo(-0.8, T); c.lineTo(-0.8, W + 1); c.moveTo(2.6, T); c.lineTo(2.6, W + 1); }
        else { c.moveTo(0.8, T + 2); c.lineTo(0.8, W); }
        c.stroke();
        if (ch.trim) { c.strokeStyle = ch.trim; c.lineWidth = 1.2; c.beginPath(); c.moveTo(-4.8, T - 0.4); c.quadraticCurveTo(0.4, T + 3.4, 4.8, T - 0.4); c.stroke(); }
        c.restore();
        torso(); edge();
        if (front && ch.emblem && ch.emblem !== 'none') kitEmblem(ch.emblem, 1, T + 6.6, ch.emblemColor || shade(col, -0.35));
      }
      if (bt) {
        c.save(); torso(); c.clip(); c.fillStyle = bt.color; c.fillRect(-9, W - 3.6, 18, 3.4); c.fillStyle = KIT_INK; c.fillRect(-9, W - 0.9, 18, 0.7); c.restore();
        if (front) { rr(c, -0.4, W - 4.1, 3.4, 4.2, 0.7); fillS(bt.buckle || '#c9a43a'); }
      }
    };
    const kitTop = () => {
      const cp = kit.cape;
      if (splitHood && front) kitCowl();
      if (cp && front) {
        if (cp.collar) { c.beginPath(); c.moveTo(-6, T + 0.4); c.quadraticCurveTo(-9.4, T - 2, -8.4, T - 5.6); c.quadraticCurveTo(0, T - 3, 8.4, T - 5.6); c.quadraticCurveTo(9.4, T - 2, 6, T + 0.4); c.closePath(); fillS(cp.lining || shade(cp.color, -0.4)); }
        for (const s of [-1, 1]) { c.beginPath(); c.moveTo(s * 4.2, T - 0.6); c.quadraticCurveTo(s * 8.6, T - 0.6, s * 8.4, T + 5.6); c.lineTo(s * 6.8, T + 5); c.quadraticCurveTo(s * 6.6, T + 1.6, s * 4, T + 1.4); c.closePath(); fillS(s < 0 ? shade(cp.color, -0.15) : cp.color); }
        for (const s of [-1, 1]) { c.beginPath(); c.arc(s * 4.4 + 0.6, T + 1.2, 1.25, 0, Math.PI * 2); fillS(cp.clasp || '#c9a43a'); }
      }
      if (front) kitPads();
    };
    const kitPads = () => {
      const pd = kit.pads;
      if (pd) for (const s of [-1, 1]) {
        c.beginPath(); c.ellipse(s * 6.8, T + 1.3, 4.2, 3.3, s * 0.25, 0, Math.PI * 2); fillS(s < 0 ? shade(pd.color, -0.18) : pd.color);
        c.beginPath(); c.ellipse(s * 6.8 - 0.8, T + 0.5, 2.5, 1.3, s * 0.25, Math.PI, Math.PI * 2); c.fillStyle = KIT_LIT; c.fill();
      }
    };
    // what sits on the shoulders stays on top of the hood and head drawn after it: they are drawn clipped round these
    const kitHoles = () => {
      const pd = kit.pads, cp = front && kit.cape;
      if (!pd && !cp) return;
      // one clip per hole (holes that overlap would cancel out in a single even-odd path)
      const hole = (add) => { c.beginPath(); c.rect(-400, -400, 800, 800); add(); c.clip('evenodd'); };
      for (const s of [-1, 1]) {
        if (pd) hole(() => { c.moveTo(s * 6.8 + 4.4, T + 1.3); c.ellipse(s * 6.8, T + 1.3, 4.4, 3.5, s * 0.25, 0, Math.PI * 2); });
        if (cp) hole(() => { c.moveTo(s * 4.4 + 2, T + 1.2); c.arc(s * 4.4 + 0.6, T + 1.2, 1.4, 0, Math.PI * 2); });
      }
    };
    // into the head's frame (head units) from the body's, for every style
    const headAt = (hy) => {
      if (bulk !== 1) c.scale(1 / bulk, 1);
      if (design) {
        c.translate(0, hy - design.lift / design.height);
        c.scale(design.head / design.width, design.head / design.height);
      }
      else if (chibi) { c.scale(1, 1 / CHIBI_BODY); c.translate(0, hy * CHIBI_BODY - 8.5); c.scale(HEAD_K * CHIBI_HEAD, HEAD_K * CHIBI_HEAD * 1.04); }
      else if (formal) { c.scale(1, 1 / FORMAL_BODY); c.translate(0, hy * FORMAL_BODY + 0.8); c.scale(HEAD_K * FORMAL_HEAD, HEAD_K * FORMAL_HEAD * 1.08); }
      else if (anime) { c.scale(1 / ANIME_SLIM, 1 / ANIME_BODY); c.translate(0, hy * ANIME_BODY + 0.6); c.scale(HEAD_K * ANIME_HEAD, HEAD_K * ANIME_HEAD * 1.06); }
      else if (o.figure) {
        // Wider silhouette with the neck and feet still anchored at the seat.
        c.scale(1 / FIGURE_W, 1 / FIGURE_H); c.translate(0, hy * FIGURE_H - 9);
        c.scale(2.04, 1.96);
      }
      else if (film) { c.scale(1 / FILM_SLIM, 1 / FILM_BODY); c.translate(0, hy * FILM_BODY - 1.7); c.scale(HEAD_K * FILM_HEAD, HEAD_K * FILM_HEAD * 1.02); }
      else { c.translate(0, hy); c.scale(HEAD_K, HEAD_K * 1.08); }
    };
    // a hood's cowl lies on the shoulders under the shoulder armour and the cape's clasps: drawn here with the body, its top
    // part later with the head (an animal head is bigger and higher: its hood stays whole, with the head)
    const animalHead = !!(look.animal && ANIMAL[look.animal] && !anime && !look.photo);
    const picShown = front && look.photo ? !!facePic(look.photo) : false;
    const splitHood = !!(kit && kit.hood && !animalHead);
    const kitCowl = () => { c.save(); headAt(T - 8.6 + (o.talking ? Math.sin(t * 10) * 0.35 : 0)); drawHood(c, kit.hood, front, 'over', fillS, edge, picShown, 'lower'); c.restore(); };
    const kitRound = () => { c.beginPath(); c.ellipse(0, 0.2, 11.6, 12, 0, 0, Math.PI * 2); };
    if (front) { kitCape(); artBack(); }

    // ---- legs ----
    if (seated && front) {
      // thighs come toward the camera and the shins drop to the floor in front of the seat
      for (const [dx, dy, col] of [[-2.4, -1.1, pantsDk], [0, 0, pants]]) {
        leg([[dx, W + 1 + dy], [7.4 + dx, W + 4.2 + dy], [8 + dx, 1 + dy]], 4.4, col);
        shoeAt(9.2 + dx, 2.1 + dy);
      }
    } else if (seated) {
      // facing away: the knees point away from the camera, mostly hidden by the body
      for (const [dx, dy, col] of [[2.2, -0.9, pantsDk], [0, 0, pantsDk]]) {
        leg([[dx, W + dy], [6.4 + dx, W - 3 + dy], [6.8 + dx, -3.4 + dy]], 4.2, col);
        shoeAt(7.6 + dx, -2.8 + dy);
      }
    } else if (o.robe && !o.robe.short) {
      // a long chiton to the ankles: sandals peek out under the hem as they walk
      for (const side of [-1, 1]) shoeAt(side * 2.4 + swing * side * 2.6 + 0.6, -0.9, walking && Math.sin(phase) * side > 0 ? 1 : 0);
      const sway = swing * 1.2;
      c.beginPath(); c.moveTo(-6.4, W + 0.5); c.lineTo(6.4, W + 0.5); c.lineTo(8 + sway, -2.2); c.quadraticCurveTo(0, -0.6, -8 + sway, -2.2); c.closePath(); fillS(o.robe.color);
      c.strokeStyle = shade(o.robe.color, -0.16); c.lineWidth = 0.7; c.beginPath();
      for (const fx of [-3.5, 0, 3.5]) { c.moveTo(fx * 0.8, W + 2); c.lineTo(fx * 1.15 + sway * 0.8, -2.4); }
      c.stroke();
      if (o.robe.trim) { c.strokeStyle = o.robe.trim; c.lineWidth = 1.2; c.beginPath(); c.moveTo(-7.8 + sway, -3.3); c.quadraticCurveTo(0, -1.7, 7.8 + sway, -3.3); c.stroke(); }
    } else if (running) {
      // long strides: the leg swinging forward lifts its knee, the one pushing off kicks its foot up behind
      for (const side of [-1, 1]) {
        const s = swing * side, rec = Math.cos(phase) * side;
        const x = side * 2.3, sw = s * 6;
        const up = Math.max(0, rec) * 5;
        const kick = s < 0 ? -s * 3.2 : 0;
        const knee = [x + sw * 0.55 + up * 0.7, -13.5 - up * 0.9];
        leg([[x, W + 1], knee, [x + sw - kick, -2.6 - up - kick]], 4.1, side < 0 ? pantsDk : pants);
        shoeAt(x + sw - kick + 0.9, -1.3, up + kick);
      }
    } else {
      for (const side of [-1, 1]) {
        const sw = swing * side * 3.4;
        const up = walking && Math.sin(phase) * side > 0 ? 1.4 : 0;
        const x = side * (design ? 3.05 : 2.5);
        leg([[x, W + 1], [x + sw * 0.45, -13], [x + sw, -2.6 - up]], 4.1, side < 0 ? pantsDk : pants);
        shoeAt(x + sw + (front ? 1.1 : -0.5), -1.3, up);
      }
    }
    // a short tunic over the legs (Hermes runs in one)
    if (o.robe && o.robe.short) {
      c.beginPath(); c.moveTo(-6.4, W + 0.5); c.lineTo(6.4, W + 0.5); c.lineTo(7.6 + swing, -12.5); c.lineTo(-7.6 + swing, -12.5); c.closePath(); fillS(o.robe.color);
      if (o.robe.trim) { c.strokeStyle = o.robe.trim; c.lineWidth = 1.1; c.beginPath(); c.moveTo(-7.4 + swing, -13.2); c.lineTo(7.4 + swing, -13.2); c.stroke(); }
    }
    // hips under the hem, so legs and torso join
    rr(c, -6, W - 2, 12, 4.4, 2); fillS(robot ? RB.dark : pants);

    const longSleeve = outfit !== 'tee';
    const arm = (side, behind) => {
      const sw = walking ? swing * side * -3.2 : 0;
      const typing = o.typing ? Math.sin(t * 20 + side) * 1.1 : 0;
      const s = [side * 6.4, T + 2.4];
      let e = [side * 7.9 + sw * 0.5, T + 10.5], h = [side * 7.4 + sw, T + 18.6];
      if (running) {     // elbows bent, pumping opposite the legs
        const pump = swing * side * -5;
        if (front) {
          e = [side * 7.4 + pump * 0.7, T + 9.5];
          h = [e[0] + 3.8 + pump * 0.45, T + 5.6 - Math.max(0, pump) * 0.5];
        } else {         // from behind the forearms point away from us: hands tuck in toward the chest
          e = [side * 8.2 + pump * 0.5, T + 10.2 - Math.max(0, -pump) * 0.4];
          h = [side * 5.4 + pump * 0.25, T + 7.4];
        }
      }
      if (seated) { e = [side * 7.4, T + 11.5]; h = [side * 2.2 + 5.5, W + 2.6]; }     // hands rest on the lap
      if (o.typing || o.reach) { e = [side * 8.6, T + 12]; h = [side * 3.4 + 4, T + 8.6 + typing]; }
      if (o.homeDesk) {
        // The home keyboard sits farther to the right than an office laptop.
        e = [behind ? -4 : 10, T + 11];
        h = [behind ? 4 : 16, T + (behind ? 4 : 7) + typing];
      }
      if (o.deskProfile) {
        s[0] = behind ? 5 : -4;
        e = [behind ? 10 : -1, T + 13];
        h = [behind ? 15 : 10, T + (behind ? 9 : 13) + typing];
      }
      if (o.wave && side === 1) { e = [11.5, T - 2]; h = [12.6, T - 11 + Math.sin(t * 12) * 1.6]; }
      if (o.tuck && side === 1 && !seated) { e = [8.3, T + 10.2]; h = [9.3, T + 19.4]; }   // holding the laptop at the side: no swing, no pump
      const sleeve = behind ? topDk : top;
      if (robot) {
        // dark joints under plates: the upper arm, the elbow, a forearm plate with a light, then the shoulder armour on top
        limb([s, e, h], 2.6, RB.dark);
        limb([s, along(s, e, 0.85)], 3.5, sleeve);
        limb([along(e, h, 0.16), along(e, h, 0.8)], 3.3, behind ? shade(RB.plate, -0.24) : shade(RB.plate, -0.06));
        c.beginPath(); c.arc(e[0], e[1], 1.5, 0, Math.PI * 2); fillS(RB.dark);
        if (!behind) { const l0 = along(e, h, 0.52), l1 = along(e, h, 0.68); c.strokeStyle = rgba(shirt, glowA); c.lineWidth = 1.1; c.beginPath(); c.moveTo(l0[0], l0[1]); c.lineTo(l1[0], l1[1]); c.stroke(); }
        c.beginPath(); c.ellipse(h[0], h[1] + 0.4, 1.5, 1.9, 0, 0, Math.PI * 2); fillS(behind ? shade(RB.mid, -0.2) : RB.mid);
        c.beginPath(); c.ellipse(side * 6.6, T + 1.4, 4, 3.3, side * 0.25, 0, Math.PI * 2); fillS(behind ? shade(RB.plate, -0.2) : RB.plate);
        c.beginPath(); c.ellipse(side * 6.6 - 0.8, T + 0.6, 2.4, 1.4, side * 0.25, Math.PI, Math.PI * 2); c.fillStyle = behind ? 'rgba(255,255,255,.12)' : 'rgba(255,255,255,.35)'; c.fill();
        return;
      }
      const plump = design ? !anime : o.figure;
      limb([s, e, h], plump ? 3.8 : 2.8, behind ? skinDk : skin);                       // the bare arm underneath
      // short sleeves stop above the elbow, rolled-up shirt sleeves at it, the rest reach the wrist
      const cuff = outfit === 'tee' ? along(s, e, 0.5) : outfit === 'shirt' ? along(s, e, 1) : along(e, h, 0.82);
      limb(outfit === 'tee' || outfit === 'shirt' ? [s, cuff] : [s, e, cuff], plump ? 5.1 : 3.6, sleeve);
      if (longSleeve && outfit !== 'shirt') {
        const k0 = along(e, h, 0.72);
        c.strokeStyle = outfit === 'blazer' || outfit === 'suit' ? '#f1f1ef' : shade(sleeve, -0.22); c.lineWidth = 3.6;
        c.beginPath(); c.moveTo(k0[0], k0[1]); c.lineTo(cuff[0], cuff[1]); c.stroke();
      }
      const glove = kit && kit.gloves ? (behind ? shade(kit.gloves.color, -0.2) : kit.gloves.color) : null;
      if (glove) limb([along(e, h, 0.55), h], 3.4, glove);
      c.beginPath(); c.ellipse(h[0], h[1] + 0.4, plump ? 2.2 : 1.4, plump ? 2.2 : 1.8, 0, 0, Math.PI * 2); fillS(glove || (behind ? skinDk : skin));
      if (extra === 'watch' && !behind) {
        const w = along(e, h, 0.84);
        c.beginPath(); c.arc(w[0], w[1], 1.35, 0, Math.PI * 2); c.fillStyle = '#25272f'; c.fill();
        c.beginPath(); c.arc(w[0], w[1], 0.75, 0, Math.PI * 2); c.fillStyle = '#d4dae4'; c.fill();
      }
    };

    // a hood bunched behind the neck
    if (outfit === 'hoodie' && front) { c.beginPath(); c.ellipse(-2, T + 0.5, 7.2, 3.2, -0.1, 0, Math.PI * 2); fillS(shade(shirt, -0.15)); }
    if (extra === 'backpack' && front) { rr(c, -10, T + 1.5, 4.6, 15, 2.2); fillS(packCol); }    // peeking out behind
    arm(-1, true);
    // neck
    rr(c, -1.8, T - 4.6, 3.6, 5.6, 1.2); fillS(robot ? RB.dark : skinDk);
    // torso: square shoulders narrowing a little to the waist
    const torso = () => {
      if (block) { rr(c, -7.4, T, 14.8, W - T + 1, 0.8); return; }
      c.beginPath();
      c.moveTo(-7.4, T + 3);
      c.quadraticCurveTo(-7.6, T, -4.6, T - 0.2);
      c.lineTo(4.6, T - 0.2);
      c.quadraticCurveTo(7.6, T, 7.4, T + 3);
      c.lineTo(6.3, W + 0.6);
      c.quadraticCurveTo(0, W + 1.4, -6.3, W + 0.6);
      c.closePath();
    };
    torso(); fillS(top);
    c.save(); torso(); c.clip();
    if (robot) drawArmor(c, front, T, W, shirt, glowA);
    else if (suited) drawSuit(c, front, T, W, suit, shirt, fem);
    else if (!o.robe) { c.save(); c.translate(0, -13.5); c.scale(0.88, 1); drawOutfit(c, outfit, front, by, shirt); c.restore(); }
    if (anime) {
      // cel shading: one hard-edged shadow on the far side and a crisp light strip on the near edge
      const sh = (pts, col) => { c.beginPath(); c.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]); c.closePath(); c.fillStyle = col; c.fill(); };
      if (front) {
        sh([3.4, T - 1, 8.5, T - 1, 8.5, W + 2, 1.8, W + 2, 2.6, T + 8], 'rgba(40,16,56,.22)');
        sh([-8, T - 1, -5.8, T - 1, -6.4, W + 2, -8, W + 2], 'rgba(255,255,255,.16)');
      } else sh([-8.5, T - 1, -2.4, T - 1, -1.6, W + 2, -8.5, W + 2], 'rgba(40,16,56,.2)');
    } else {
      const g = c.createLinearGradient(-8, 0, 8, 0);
      g.addColorStop(0, front ? `rgba(255,255,255,${film ? 0.2 : 0.12})` : 'rgba(20,10,40,.16)');
      g.addColorStop(0.55, 'rgba(0,0,0,0)');
      g.addColorStop(1, front ? `rgba(20,10,40,${film ? 0.26 : 0.18})` : 'rgba(255,255,255,.08)');
      c.fillStyle = g; c.fillRect(-8, T - 1, 16, W - T + 3);
      if (film) { const v = c.createLinearGradient(0, T, 0, W + 1); v.addColorStop(0, 'rgba(255,255,255,.1)'); v.addColorStop(0.45, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(20,10,30,.22)'); c.fillStyle = v; c.fillRect(-8, T - 1, 16, W - T + 3); }
    }
    c.restore();
    if (design && front && !art && !suited && neckwear === 'none') {
      if (mochi) {
        // A little embroidered daisy, below the collar and clear of the strap.
        c.fillStyle = '#fff8e6';
        for (let i = 0; i < 5; i++) {
          const a = i * Math.PI * 0.4;
          c.beginPath(); c.arc(-2.8 + Math.cos(a) * 1.25, T + 8 + Math.sin(a) * 1.7, 0.92, 0, Math.PI * 2); c.fill();
        }
        c.fillStyle = '#e3872d'; c.beginPath(); c.arc(-2.8, T + 8, 0.89, 0, Math.PI * 2); c.fill();
      } else if (block) {
        for (const x of [-5, 1.7]) {
          rr(c, x, T + 9, 3.6, 5.4, 0.4); fillS(top);
          c.fillStyle = topDk; c.fillRect(x, T + 10, 3.6, 1.1);
        }
      }
    }
    if (outfit === 'hoodie' && !front) { rr(c, -5, T - 1.6, 10, 6, 3); fillS(shade(shirt, -0.12)); }
    if (!robot && (!suited || neckwear === 'necklace')) drawNeckwear(c, neckwear, outfit, front, T, accent, fillS);
    if (kit) kitBody();
    if (art && art.body) { c.save(); c.translate(0, T); drawArt(c, art.body, front); c.restore(); }
    if (o.robe && o.robe.sash) {
      // the himation draped over one shoulder
      c.save(); torso(); c.clip();
      c.beginPath(); c.moveTo(-7.8, T - 0.6); c.lineTo(-3.2, T - 0.6); c.lineTo(7.8, W - 1.2); c.lineTo(7.8, W + 2.6); c.lineTo(3.2, W + 2.6); c.closePath(); fillS(o.robe.sash);
      if (o.robe.trim) { c.strokeStyle = o.robe.trim; c.lineWidth = 0.9; c.beginPath(); c.moveTo(-3.2, T - 0.6); c.lineTo(7.8, W - 1.2); c.stroke(); }
      c.restore();
    }
    if (extra === 'backpack') {
      if (front) {
        c.strokeStyle = shade(packCol, -0.25); c.lineWidth = 1.5;
        c.beginPath(); c.moveTo(-4.6, T + 0.4); c.lineTo(-5.2, T + 13); c.moveTo(4.8, T + 0.4); c.lineTo(5.3, T + 12); c.stroke();
      } else {
        rr(c, -6.2, T + 2, 12.4, 15.5, 3); fillS(packCol);
        rr(c, -6.2, T + 2, 12.4, 5.5, 3); fillS(shade(packCol, -0.15));
        rr(c, -3.6, T + 10.5, 7.2, 4.6, 1.5); fillS(shade(packCol, 0.08));
      }
    }
    if (extra === 'bag') {
      // a cross-body strap from the near shoulder to a bag on the far hip
      const [s0, s1] = front ? [[5.4, T + 0.4], [-5.6, W - 2]] : [[-5.4, T + 0.4], [5.6, W - 2]];
      c.strokeStyle = '#4a3324'; c.lineWidth = 1.3; c.beginPath(); c.moveTo(s0[0], s0[1]); c.lineTo(s1[0], s1[1]); c.stroke();
      rr(c, s1[0] - (front ? 4 : 2), W - 5.4, 6, 5.2, 1.4); fillS('#7a5236');
      c.fillStyle = 'rgba(0,0,0,.18)'; c.fillRect(s1[0] - (front ? 4 : 2), W - 5.4, 6, 1.8);
    }
    if (o.badge) { c.beginPath(); c.arc(front ? 4 : -4, T + 6, 1.5, 0, Math.PI * 2); c.fillStyle = o.badge; c.fill(); }
    arm(1, false);
    if (kit) kitTop();
    if (!front) { kitCape(); artBack(); if (splitHood) kitCowl(); if (kit) kitPads(); }   // from behind: the hood over the cape, the shoulder armour over both
    // a closed laptop held at the side in the near hand, in the body's own frame so it bobs and leans with them (it used
    // to sit at a fixed spot beside the feet and hung in the air while they ran; under the far arm the torso hid it)
    if (o.tuck && !seated) {
      c.save(); c.translate(10.4, T + 13.6); c.rotate(running ? 0.22 : 0.08);
      rr(c, -2.4, -8.8, 4.8, 17.6, 1.1); c.fillStyle = '#c4cad2'; c.fill();
      c.strokeStyle = 'rgba(70,76,88,.55)'; c.lineWidth = 0.6; c.stroke();
      c.fillStyle = '#8f959e'; c.fillRect(1.3, -8.8, 1.1, 17.6);
      c.fillStyle = 'rgba(255,255,255,.6)'; c.fillRect(-2.4, -8.8, 4.8, 0.8);
      if (front) { c.fillStyle = 'rgba(255,255,255,.75)'; c.beginPath(); c.arc(-0.4, -1, 0.9, 0, Math.PI * 2); c.fill(); }   // the logo on the lid
      c.restore();
      c.beginPath(); c.ellipse(9.4, T + 20.2, 1.8, 2, 0, 0, Math.PI * 2); fillS(robot ? RB.mid : skin);   // the fingers round its bottom edge
    }
    // ---- head, in head units ----
    const hy = T - 8.6 + (o.talking ? Math.sin(t * 10) * 0.35 : 0);
    c.save();
    if (kit) kitHoles();
    headAt(hy);
    if (robot) {
      drawRobotHead(c, front, shirt, glowA, t, o, fillS);
      c.restore();
      c.restore();
      return;
    }
    // your photo makes it a person (an animal look with a photo shows the photo, and a drawn person from behind)
    if (look.animal && ANIMAL[look.animal] && !anime && !look.photo) {
      // a bigger head than a person's, raised off the shoulders: the cute proportions of the design (chibi is big already)
      if (!chibi) { c.translate(0, -5.5); c.scale(1.42, 1.42); }
      if (art && front) { if (kit) drawKitHead(c, kit, front, 'back', fillS, edge, kitRound, false); drawArt(c, art.headBack, front); }   // (from behind it is the near side: after the head)
      drawAnimalHead(c, look.animal, skin, front, t, o, fillS);
      if (!noFace) drawEyewear(c, eyewear, front);
      drawAccessory(c, look, front, 0, shirt, fillS, edge, accent);
      if (art) { if (!front) drawArt(c, art.headBack, front); if (kit) drawKitHead(c, kit, front, 'over', fillS, edge, kitRound, false); drawArt(c, art.head, front); }
      c.restore();
      c.restore();
      return;
    }
    if (art && front) { if (kit) drawKitHead(c, kit, front, 'back', fillS, edge, kitRound, picShown, splitHood); drawArt(c, art.headBack, front); }   // (from behind it is the near side: after the head)
    // your photo in place of the drawn head, seen from the front (from behind: the drawn head and hair)
    const pic = front && look.photo ? facePic(look.photo) : null;
    if (pic) {
      const oval = () => { c.beginPath(); c.ellipse(0, 0.4, 12.2, 13.2, 0, 0, Math.PI * 2); };
      c.save();
      if (flip) c.scale(-1, 1);   // the picture the right way round
      oval(); c.fillStyle = skin; c.fill();
      c.save(); oval(); c.clip(); c.drawImage(pic, -13.2, -12.8, 26.4, 26.4); c.restore();
      oval(); edge(film ? 0.5 : 0.7);
      c.restore();
      drawAccessory(c, look, front, 0, shirt, fillS, edge, accent);
      if (art) { if (!front) drawArt(c, art.headBack, front); if (kit) drawKitHead(c, kit, front, 'over', fillS, edge, kitRound, true, splitHood); drawArt(c, art.head, front); }
      c.restore();
      c.restore();
      return;
    }
    // hair that hangs behind the head (front view)
    if (front && !noHair && look.hairStyle === 'long') {
      c.beginPath(); c.moveTo(-11.5, -2); c.quadraticCurveTo(-14, 14, -9, 19); c.lineTo(-2, 16); c.lineTo(-4, 2); c.closePath(); fillS(hairDk);
    }
    if (front && !noHair && look.hairStyle === 'ponytail') {
      c.beginPath(); c.ellipse(-12.5, 5, 3.6, 8, 0.35, 0, Math.PI * 2); fillS(hairDk);
    }
    c.beginPath(); c.arc(front ? -9.8 : 9.8, 1.4, 2.3, 0, Math.PI * 2); fillS(skinDk);    // ear
    // skull and jaw: the chin turns with the face toward the camera side
    const chin = front ? 4.6 : 0;
    const head = () => {
      if (block) { rr(c, -11.9, -11.2, 23.8, 22.6, 3.1); return; }
      c.beginPath();
      if (film) { c.moveTo(-0.5, -11.8); c.bezierCurveTo(7, -12, 12.3, -7.4, 12.1, -0.8); c.bezierCurveTo(11.9, 5.4, 8.8 + chin * 0.25, 10.2, chin + 2.3, 11.5); c.quadraticCurveTo(chin, 12.3, chin - 2.7, 11.6); c.bezierCurveTo(-6.6 + chin * 0.3, 10.7, -12.1, 5.8, -12.1, -0.6); c.bezierCurveTo(-12.1, -7.6, -7, -11.6, -0.5, -11.8); c.closePath(); return; }
      c.moveTo(-0.5, -11.6);
      c.bezierCurveTo(6.8, -11.8, 11.6, -7.2, 11.4, -0.8);
      c.bezierCurveTo(11.2, 4.8, 8 + chin * 0.3, 10, chin + 1.8, 11.7);
      c.quadraticCurveTo(chin, 12.5, chin - 2.2, 11.8);
      c.bezierCurveTo(-6 + chin * 0.3, 10.8, -11.4, 5.4, -11.4, -0.6);
      c.bezierCurveTo(-11.4, -7.6, -6.6, -11.4, -0.5, -11.6);
      c.closePath();
    };
    if (film) { const g = c.createRadialGradient(front ? 5 : -2, -4.5, 1, front ? 3 : 0, -1, 17); g.addColorStop(0, mix(skin, '#ffffff', 0.16)); g.addColorStop(0.55, skin); g.addColorStop(1, shade(skin, -0.2)); head(); c.fillStyle = g; c.fill(); edge(0.4); }
    else { head(); fillS(skin); }
    // the side of the face away from the light, and the jaw's shadow
    c.save(); head(); c.clip();
    c.fillStyle = rgba(skinDk, film ? 0.28 : 0.7);
    c.beginPath(); c.ellipse(front ? -11 : 10, 2, 6, 13, 0, 0, Math.PI * 2); c.fill();
    if (film) {
      const puff = (x, y, r, col) => { const g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, col); g.addColorStop(1, rgba(mix(skin, '#e0655a', 0.4), 0)); c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2); };
      if (front) { puff(10, 4, 3.9, rgba(mix(skin, '#e0655a', 0.55), 0.42)); puff(-0.9, 4.1, 3, rgba(mix(skin, '#e0655a', 0.55), 0.32)); }
      if (!noHair && !['bald', 'buzz'].includes(look.hairStyle)) { const f = c.createLinearGradient(0, -11, 0, -3); f.addColorStop(0, rgba(shade(skin, -0.42), 0.5)); f.addColorStop(1, rgba(shade(skin, -0.42), 0)); c.fillStyle = f; c.fillRect(-13, -12, 26, 9); }
    }
    // anime: the fringe casts a hard shadow along the hairline
    if (anime && !noHair && !['bald', 'buzz'].includes(look.hairStyle)) { c.fillStyle = rgba(skinDk, 0.8); c.beginPath(); c.ellipse(front ? 2 : 0, -5.4, 12.5, 3.3, front ? 0.08 : 0, 0, Math.PI * 2); c.fill(); }
    c.restore();

    if (noFace) { /* a mask the AI drew covers the face */ }
    else if (front && (film || block)) { /* the features go on after the hair, so a fringe or a bob never hides an eye */ }
    else if (front && anime) drawAnimeFace(c, iris || mix(look.shirt, '#5a3426', 0.45), skin, hairDk, femLook(look), t, o);
    else if (front && chibi) {
      const blink = !REDUCED && (Math.floor(t * 10 + (o.seed || 0)) % 37 === 0);
      for (const [ex, w] of [[1.5, 1.75], [8.3, 1.95]]) {
        if (blink) { c.strokeStyle = '#2a2235'; c.lineWidth = 0.75; c.beginPath(); c.moveTo(ex - w, 1.2); c.quadraticCurveTo(ex, 2.2, ex + w, 1.2); c.stroke(); continue; }
        c.beginPath(); c.ellipse(ex, 1, w, 2.45, 0, 0, Math.PI * 2); c.fillStyle = '#2a2235'; c.fill();
        c.beginPath(); c.ellipse(ex, 1.9, w * 0.7, 1.2, 0, 0, Math.PI * 2); c.fillStyle = iris ? mix(iris, '#2a2235', 0.25) : '#5a3c5e'; c.fill();
        c.beginPath(); c.arc(ex + 0.55, 0.05, 0.75, 0, Math.PI * 2); c.fillStyle = '#ffffff'; c.fill();
        c.beginPath(); c.arc(ex - 0.6, 2.3, 0.35, 0, Math.PI * 2); c.fill();
      }
      c.strokeStyle = rgba(hairDk, 0.7); c.lineWidth = 0.6;
      c.beginPath(); c.moveTo(0, -2.7); c.quadraticCurveTo(1.5, -3.4, 3, -2.9); c.moveTo(6.8, -2.9); c.quadraticCurveTo(8.3, -3.5, 10, -2.8); c.stroke();
      c.fillStyle = 'rgba(255,128,128,.32)';
      for (const [cx, cy] of [[-1.6, 4.6], [10.6, 4.3]]) { c.beginPath(); c.ellipse(cx, cy, 1.9, 1.05, 0, 0, Math.PI * 2); c.fill(); }
      if (o.talking && Math.sin(t * 14) > 0) { c.beginPath(); c.ellipse(4.9, 6.2, 1.2, 0.95, 0, 0, Math.PI * 2); c.fillStyle = '#6e3a3e'; c.fill(); }
      else { c.strokeStyle = '#4a2a30'; c.lineWidth = 0.7; c.beginPath(); c.moveTo(3.9, 5.7); c.quadraticCurveTo(4.9, 6.6, 5.9, 5.7); c.stroke(); }
    } else if (front) {
      const blink = !REDUCED && (Math.floor(t * 10 + (o.seed || 0)) % 37 === 0);
      c.strokeStyle = rgba(hairDk, 0.8); c.lineWidth = 1;
      c.beginPath(); c.moveTo(0.8, -3.9); c.quadraticCurveTo(2.8, -4.9, 4.9, -4.3); c.moveTo(6.7, -4.3); c.quadraticCurveTo(8.6, -4.9, 10.3, -3.8); c.stroke();
      // eyes: almond whites, a brown iris looking ahead, and the upper lid; the far eye is a little narrower
      const line = shade(skin, -0.4);
      for (const [ex, w] of [[2.9, 1.7], [8.4, 2]]) {
        const eye = () => { c.beginPath(); c.moveTo(ex - w, 0.4); c.quadraticCurveTo(ex, -1.9, ex + w, 0.2); c.quadraticCurveTo(ex, 2, ex - w, 0.4); c.closePath(); };
        if (!blink) {
          eye(); c.fillStyle = '#f3eee8'; c.fill();
          c.save(); eye(); c.clip();
          c.beginPath(); c.arc(ex + 0.35, 0.2, 1.2, 0, Math.PI * 2); c.fillStyle = iris || '#5a3c2c'; c.fill();
          c.beginPath(); c.arc(ex + 0.35, 0.2, 0.55, 0, Math.PI * 2); c.fillStyle = '#1c1418'; c.fill();
          c.restore();
        }
        c.strokeStyle = '#2b2026'; c.lineWidth = 0.75;
        c.beginPath(); c.moveTo(ex - w, 0.4); c.quadraticCurveTo(ex, blink ? 0.9 : -1.9, ex + w, 0.2); c.stroke();
      }
      c.strokeStyle = line; c.lineWidth = 0.85;
      c.beginPath(); c.moveTo(6.3, 1); c.quadraticCurveTo(7.5, 3.3, 6.1, 3.8); c.stroke();          // nose
      if (o.talking && Math.sin(t * 14) > 0) { c.beginPath(); c.ellipse(5.6, 6.3, 1.4, 1, 0, 0, Math.PI * 2); c.fillStyle = '#6e3a3e'; c.fill(); }
      else {
        c.strokeStyle = shade(skin, -0.32); c.lineWidth = 0.9;
        c.beginPath(); c.moveTo(4, 6.1); c.quadraticCurveTo(5.6, 6.6, 7.3, 6); c.stroke();
        c.fillStyle = fem ? rgba(mix(skin, '#c2575c', 0.45), 0.95) : rgba(shade(skin, -0.12), 0.9); c.beginPath(); c.ellipse(5.7, 7, 1.4, 0.55, 0, 0, Math.PI * 2); c.fill();   // lower lip
      }
    }
    if (!chibi && !noFace) drawFacial(c, look.facial || 'none', front, chin, hair, head);
    if (front && !noFace && extra === 'freckles') {
      c.fillStyle = rgba(shade(skin, -0.38), 0.75);
      for (const [x, y] of [[1.4, 3.1], [2.5, 3.9], [3.5, 2.9], [8.6, 3.3], [9.6, 2.7], [10.2, 3.8]]) { c.beginPath(); c.arc(x, y, 0.42, 0, Math.PI * 2); c.fill(); }
    }
    const fillHair = film ? (col) => { const g = c.createLinearGradient(-4, -14, 3, 12); g.addColorStop(0, mix(col, hairHi, 0.55)); g.addColorStop(0.5, col); g.addColorStop(1, shade(col, -0.2)); c.fillStyle = g; c.fill(); edge(0.4); } : fillS;
    // Tuck a high bun under a fitted hat without changing the saved hairstyle.
    const hairLook = design && look.hairStyle === 'bun' && (HATS.includes(look.acc) || ['beret', 'fedora'].includes(look.acc))
      ? { ...look, hairStyle: 'side' } : look;
    if (!noHair) drawHair(c, hairLook, front, 0, hair, hairDk, hairHi, mochi ? fillS : fillHair);
    if (design) {
      if (!noHair && mochi) drawMochiHair(c, hairLook, front, hair, hairDk, fillS);
      if (!noHair && block) drawBlockLocks(c, hairLook, front, hair, hairDk, hairHi, fillS);
      if (front && !noFace && !anime) drawSpriteFace(c, block, iris, hairDk, t, o);
    } else if (o.figure) {
      drawFigureHair(c, look, hair, front);
      if (front) drawFigureFace(c, iris || '#442433', hairDk, t, o);
    } else if (film) { if (!noHair) drawFilmHair(c, look, front, hair, hairHi); if (front && !noFace) drawFilmFace(c, iris || mix(look.shirt, '#5b3a26', 0.62), skin, hairDk, femLook(look), t, o); }
    if (anime && !noHair) drawAnimeHair(c, hairLook, front, hair, hairHi, fillS);
    if (kemono) drawKemonoEars(c, kemono, look.skin, fillS);
    if (extra === 'earrings') { c.beginPath(); c.arc(front ? -9.9 : 9.9, 4.4, 1.15, 0, Math.PI * 2); fillS('#d8b25a'); }
    if (noFace) { /* no glasses over a mask */ }
    else if (film && front && ['glasses', 'round', 'half'].includes(eyewear)) drawFilmGlasses(c, eyewear);
    else if (film && front) { c.save(); c.translate(5.4, -0.4); c.scale(1.2, 1.2); c.translate(-5.4, 0); drawEyewear(c, eyewear, front); c.restore(); }
    else drawEyewear(c, eyewear, front);
    if (!design || !(kit?.helmet || kit?.hood)) drawAccessory(c, look, front, 0, shirt, fillS, edge, accent, mochi);
    if (art) { if (!front) drawArt(c, art.headBack, front); if (kit) drawKitHead(c, kit, front, 'over', fillS, edge, head, false, splitHood); drawArt(c, art.head, front); }
    c.restore();
    c.restore();
  }

  // The office figures share the existing wardrobe, poses and blink clock.
  // Custom costumes, pets and photos retain their own authored proportions.
  const FIGURE_W = 1.86, FIGURE_H = 1.32;
  function actorDesign25(a) {
    if (localDesign25 === 'original' || Office.in3d() || !(a.agent || a.isPlayer) || ROBOT || a.morph || a.lying?.()) return null;
    // Photos and animal heads have their own silhouettes. AI kits, including
    // helmets and masks, use the same body/head transforms as human avatars.
    return a.look && !a.look.photo && !a.look.animal ? design25(localDesign25) : null;
  }
  function drawMochiHair(c, look, front, hair, dark, fillS) {
    if (['bald', 'buzz'].includes(look.hairStyle) || HATS.includes(look.acc)) return;
    const shine = mix(hair, '#ffd19f', 0.29);
    const lock = (x, y, w, h, angle) => {
      c.beginPath(); c.ellipse(x, y, w, h, angle, 0, Math.PI * 2); fillS(hair);
      c.strokeStyle = shine; c.lineWidth = 1.1;
      c.beginPath(); c.ellipse(x, y, w * 0.75, h * 0.62, angle, 3.65, 4.96); c.stroke();
    };
    if (look.hairStyle === 'bun') {
      lock(-5.6, -15.5, 6.9, 6.3, -0.4);
      c.strokeStyle = '#ffba43'; c.lineWidth = 2.1;
      c.beginPath(); c.arc(-4.2, -7.5, 6.4, 3.54, 5.2); c.stroke();
    }
    if (!front || !['long', 'bun', 'ponytail', 'side'].includes(look.hairStyle)) return;
    c.strokeStyle = dark; c.lineWidth = 2;
    c.beginPath(); c.moveTo(-7, -4); c.quadraticCurveTo(-10, 3, -6, 6); c.stroke();
    lock(8.3, -9.1, 6.1, 3.55, 0.78);
    lock(-4.1, -8.7, 9.65, 4.05, -0.56);
  }
  function drawBlockLocks(c, look, front, hair, dark, light, fillS) {
    if (['bald', 'buzz'].includes(look.hairStyle) || HATS.includes(look.acc)) return;
    const tile = (x, y, w, h, color) => {
      rr(c, x, y, w, h, 0.65); fillS(color);
      c.fillStyle = light; c.fillRect(x + 0.5, y + 0.5, w - 1, 1.3);
    };
    if (look.hairStyle === 'bun') {
      tile(-10, -20, 11, 9, hair);
      tile(-8, -15, 10, 3, '#ffbd40');
    }
    tile(-12, -10, 6, front ? 11 : 16, dark);
    tile(-9, -14, 10, 9, hair);
    tile(0, -13, 9, 7.5, hair);
    tile(8, -10, 4.5, 6, dark);
    if (front) tile(-7, -8, 6, 6, hair);
  }
  function drawSpriteFace(c, square, iris, brow, t, o) {
    const blink = !REDUCED && Math.floor(t * 10 + (o.seed || 0)) % 37 === 0;
    const ink = '#301927';
    c.save();
    for (const x of [1.9, 8.8]) {
      const w = x < 5 ? 1.65 : 1.85;
      c.strokeStyle = brow; c.lineWidth = 0.9;
      c.beginPath(); c.moveTo(x - w, -3.7); c.quadraticCurveTo(x, square ? -3.7 : -5, x + w, -4); c.stroke();
      c.fillStyle = ink;
      if (blink) c.fillRect(x - w, 0.7, w * 2, 1);
      else if (square) {
        c.fillRect(x - 1.4, -1.8, 2.8, 5);
        c.fillStyle = iris || '#653f32'; c.fillRect(x - 1.4, 1.9, 2.8, 1.3);
      } else {
        c.beginPath(); c.ellipse(x, 0.45, w, 2.75, 0, 0, Math.PI * 2); c.fill();
        c.fillStyle = iris || '#975632'; c.beginPath(); c.ellipse(x, 1.85, w * 0.72, 0.95, 0, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#fffbe5'; c.beginPath(); c.arc(x - 0.46, -0.94, 0.76, 0, Math.PI * 2); c.fill();
      }
      c.fillStyle = 'rgba(236,83,74,.42)';
      const cx = x < 5 ? -1.2 : 10;
      if (square) c.fillRect(cx - 1.45, 4, 2.9, 1.7);
      else { c.beginPath(); c.ellipse(cx, 4.2, 1.95, 1.15, 0, 0, Math.PI * 2); c.fill(); }
    }
    c.strokeStyle = ink; c.lineWidth = 0.9; c.beginPath();
    c.moveTo(3.4, 6); c.quadraticCurveTo(5.5, 8.3, 7.6, 5.9); c.stroke();
    if (o.talking && Math.sin(t * 14) > 0) { c.fillStyle = '#a64448'; c.fill(); }
    c.restore();
  }
  function officeFigure(a) {
    if (!foundryActors() || CHAR_STYLE !== 'film' || !(a.agent || a.isPlayer) || ROBOT || a.morph) return false;
    const l = a.look;
    return !!l && !l.animal && !l.photo && !l.art && !(a.lying && a.lying());
  }
  function drawFigureHair(c, look, hair, front) {
    const style = look.hairStyle;
    if (['bald', 'buzz'].includes(style) || HATS.includes(look.acc)) return;
    const lock = (x, y, w, h, angle) => {
      c.save(); c.translate(x, y); c.rotate(angle);
      const g = c.createLinearGradient(0, -h, 0, h);
      g.addColorStop(0, mix(hair, '#ffbb88', 0.32)); g.addColorStop(0.5, hair); g.addColorStop(1, shade(hair, -0.34));
      c.beginPath(); c.ellipse(0, 0, w, h, 0, 0, Math.PI * 2);
      c.fillStyle = g; c.fill(); c.restore();
    };
    if (style === 'bun') {
      lock(-5.2, -15.4, 6.7, 6.2, -0.3);
      c.strokeStyle = '#ffbc39'; c.lineWidth = 1.6; c.beginPath();
      c.arc(-4, -7.2, 6.3, 3.65, 5.18); c.stroke();
    }
    if (front && style === 'long') {
      lock(-11.2, 7, 4.3, 11.4, 0.04); lock(-9, 12, 3.2, 7, -0.3);
    }
    if (front && ['long', 'bun', 'slick'].includes(style)) {
      lock(-5.3, -8.4, 8.9, 4.6, -0.56);
      lock(7.8, -9.4, 6.8, 3.5, 0.75);
    }
  }
  function drawFigureFace(c, iris, brow, t, o) {
    const blink = !REDUCED && Math.floor(t * 10 + (o.seed || 0)) % 37 === 0;
    c.save(); c.lineCap = 'round';
    for (const x of [1.1, 9.1]) {
      const r = x < 5 ? 2.1 : 1.72;
      c.lineWidth = 1.1; c.strokeStyle = brow;
      c.beginPath(); c.moveTo(x - r, -3.8); c.quadraticCurveTo(x, -5.6, x + r, -4); c.stroke();
      if (blink) { c.beginPath(); c.moveTo(x - r, 1); c.lineTo(x + r, 1); c.stroke(); continue; }
      const g = c.createLinearGradient(0, -2, 0, 4);
      g.addColorStop(0, '#170f23'); g.addColorStop(0.6, '#241424'); g.addColorStop(1, mix(iris, '#fba85c', 0.32));
      c.fillStyle = g; c.beginPath(); c.ellipse(x, 0.5, r, 3.1, 0, 0, 2 * Math.PI); c.fill();
      c.fillStyle = '#fff9ec'; c.beginPath(); c.arc(x - 0.5, -1, 0.78, 0, 2 * Math.PI); c.fill();
      c.fillStyle = 'rgba(237,87,75,.34)'; c.beginPath(); c.ellipse(x - 1.3, 4.3, 2.1, 0.96, 0, 0, 2 * Math.PI); c.fill();
    }
    c.strokeStyle = '#70322f'; c.beginPath(); c.moveTo(3.2, 6.2); c.quadraticCurveTo(5.4, 8.6, 7.7, 6.1); c.stroke();
    if (o.talking && Math.sin(t * 14) > 0) { c.fillStyle = '#a64448'; c.fill(); }
    c.restore();
  }
  // the animated-film face (head frame, 3/4 view looking toward +x): round glossy eyes under real lids, soft brows, a small lit nose
  function drawFilmFace(c, ic, skin, hairDk, fem, t, o) {
    const blink = !REDUCED && (Math.floor(t * 10 + (o.seed || 0)) % 37 === 0), lash = mix(hairDk, '#17100e', 0.65), lid = shade(skin, -0.05), ey = -0.3;
    for (const [ex, rx, ry, out] of [[2.05, 2.15, 2.7, -1], [8.75, 3.05, 3.2, 1]]) {
      c.fillStyle = rgba(shade(skin, -0.3), 0.26); c.beginPath(); c.ellipse(ex, ey - 0.15, rx + 0.75, ry + 0.65, 0, 0, Math.PI * 2); c.fill();
      if (blink) {
        c.fillStyle = lid; c.beginPath(); c.ellipse(ex, ey, rx, ry, 0, 0, Math.PI * 2); c.fill();
        c.strokeStyle = lash; c.lineWidth = 0.75; c.beginPath(); c.moveTo(ex - rx, ey + 0.6); c.quadraticCurveTo(ex, ey + ry * 0.85, ex + rx, ey + 0.5); c.stroke();
        continue;
      }
      const eye = () => { c.beginPath(); c.ellipse(ex, ey, rx, ry, 0, 0, Math.PI * 2); };
      eye(); c.fillStyle = '#fbf7f1'; c.fill();
      c.save(); eye(); c.clip();
      const ir = ry * 0.74, ix = ex + rx * 0.17, iy = ey + 0.2, g = c.createRadialGradient(ix - ir * 0.1, iy + ir * 0.42, ir * 0.1, ix, iy, ir);
      g.addColorStop(0, mix(ic, '#ffe8bf', 0.58)); g.addColorStop(0.5, ic); g.addColorStop(0.86, shade(ic, -0.42)); g.addColorStop(1, shade(ic, -0.7));
      c.fillStyle = g; c.beginPath(); c.arc(ix, iy, ir, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#0f0b0d'; c.beginPath(); c.arc(ix, iy, ir * 0.46, 0, Math.PI * 2); c.fill();
      c.fillStyle = 'rgba(40,24,30,.2)'; c.fillRect(ex - rx, ey - ry, rx * 2, ry * 0.92);
      const top = ey - ry * 0.66;                                       // the upper lid: skin coming down over the ball
      c.fillStyle = lid; c.beginPath(); c.moveTo(ex - rx - 0.3, ey - ry - 0.4); c.lineTo(ex + rx + 0.3, ey - ry - 0.4); c.lineTo(ex + rx + 0.3, top + 0.8); c.quadraticCurveTo(ex, top - 1.15, ex - rx - 0.3, top + 0.9); c.closePath(); c.fill();
      c.fillStyle = rgba(shade(skin, -0.05), 0.92); c.beginPath(); c.moveTo(ex - rx, ey + ry); c.lineTo(ex + rx, ey + ry); c.lineTo(ex + rx, ey + ry * 0.68); c.quadraticCurveTo(ex, ey + ry * 1.02, ex - rx, ey + ry * 0.68); c.closePath(); c.fill();
      c.restore();
      c.fillStyle = '#ffffff'; c.beginPath(); c.arc(ix - ir * 0.34, iy - ir * 0.36, ir * 0.29, 0, Math.PI * 2); c.fill();
      c.fillStyle = 'rgba(255,255,255,.72)'; c.beginPath(); c.arc(ix + ir * 0.36, iy + ir * 0.34, ir * 0.13, 0, Math.PI * 2); c.fill();
      c.strokeStyle = lash; c.lineWidth = fem ? 0.95 : 0.72; c.beginPath(); c.moveTo(ex - rx, top + 0.82); c.quadraticCurveTo(ex, top - 1.15, ex + rx, top + 0.8); c.stroke();
      if (fem) { const ox = out > 0 ? ex + rx : ex - rx; c.lineWidth = 0.7; c.beginPath(); c.moveTo(ox, top + 0.8); c.lineTo(ox + out * 0.85, top + 0.05); c.stroke(); }
    }
    c.fillStyle = rgba(shade(hairDk, -0.08), 0.92);
    for (const [x0, x1, y0, y1, arch] of [[0.15, 4.2, -5.55, -6.15, -7.05], [6.8, 11.8, -6.35, -5.55, -7.7]]) {
      c.beginPath(); c.moveTo(x0, y0 + 0.2); c.quadraticCurveTo((x0 + x1) / 2, arch, x1, y1); c.quadraticCurveTo((x0 + x1) / 2, arch + 1.15, x0 + 0.15, y0 + 0.75); c.closePath(); c.fill();
    }
    c.fillStyle = rgba(shade(skin, -0.32), 0.42); c.beginPath(); c.ellipse(5.65, 3.75, 1.7, 0.64, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = rgba(mix(skin, '#ffffff', 0.5), 0.75); c.beginPath(); c.ellipse(5.95, 2.65, 0.8, 0.55, 0, 0, Math.PI * 2); c.fill();
    if (o.talking && Math.sin(t * 14) > 0) {
      const m = () => { c.beginPath(); c.moveTo(3.5, 6.35); c.quadraticCurveTo(5.4, 5.85, 7.4, 6.25); c.quadraticCurveTo(5.6, 9.4, 3.5, 6.35); c.closePath(); };
      m(); c.fillStyle = '#5a2226'; c.fill(); c.save(); m(); c.clip(); c.fillStyle = '#fbf5ee'; c.fillRect(3.3, 5.7, 4.3, 1.05); c.fillStyle = '#c75d62'; c.beginPath(); c.ellipse(5.5, 8.8, 1.6, 0.95, 0, 0, Math.PI * 2); c.fill(); c.restore();
    } else {
      c.fillStyle = mix(skin, '#c8565a', fem ? 0.56 : 0.26); c.beginPath(); c.ellipse(5.5, 7.3, 1.72, 0.66, 0, 0, Math.PI * 2); c.fill();
      c.strokeStyle = mix(shade(skin, -0.5), '#6e2f33', 0.55); c.lineWidth = 0.62; c.beginPath(); c.moveTo(3.25, 6.25); c.quadraticCurveTo(5.5, 7.3, 7.75, 6.1); c.stroke();
    }
  }
  // sculpted shine over any haircut: one soft band across the crown
  function drawFilmHair(c, look, front, hair, hairHi) {
    const style = look.hairStyle || 'short'; if (style === 'bald' || style === 'buzz') return;
    const cx = front ? -1 : 0;
    c.lineCap = 'round'; c.strokeStyle = rgba(mix(hairHi, '#fff4de', 0.3), 0.15); c.lineWidth = 2.4; c.beginPath(); c.arc(cx, -1, 9.4, Math.PI * 1.2, Math.PI * 1.56); c.stroke();
    c.strokeStyle = rgba(mix(hairHi, '#ffffff', 0.45), 0.26); c.lineWidth = 0.6; c.beginPath(); c.arc(cx, -1, 9.7, Math.PI * 1.26, Math.PI * 1.44); c.stroke();
  }
  // thin frames sized for the big eyes (sunglasses keep the usual drawing)
  function drawFilmGlasses(c, kind) {
    const frame = '#2c2428';
    for (const [x, r] of [[2.05, 3.05], [8.75, 3.75]]) {
      c.fillStyle = 'rgba(255,255,255,.07)'; c.beginPath(); c.arc(x, -0.3, r, 0, Math.PI * 2); c.fill();
      c.strokeStyle = frame; c.lineWidth = 0.62; c.beginPath(); if (kind === 'half') c.arc(x, -0.3, r, -0.1, Math.PI + 0.1); else c.arc(x, -0.3, r, 0, Math.PI * 2); c.stroke();
    }
    c.lineWidth = 0.58; c.beginPath(); c.moveTo(5.05, -0.9); c.quadraticCurveTo(5.1, -1.5, 5.15, -0.9); c.moveTo(12.45, -0.7); c.lineTo(13.2, -1.1); c.stroke();
  }
  // anime eyes, brows, nose and mouth (head frame, front view; the face looks toward +x, so the near eye is the bigger one at x 8.6)
  function drawAnimeFace(c, ic, skin, hairDk, fem, t, o) {
    const blink = !REDUCED && (Math.floor(t * 10 + (o.seed || 0)) % 37 === 0);
    const lash = '#26141e';
    c.strokeStyle = rgba(shade(hairDk, -0.2), 0.85); c.lineWidth = 0.7;
    c.beginPath(); c.moveTo(0.4, -4.9); c.quadraticCurveTo(2.4, -5.9, 4.6, -5.2); c.moveTo(6.4, -5.3); c.quadraticCurveTo(8.8, -6.1, 11, -4.8); c.stroke();
    for (const [ex, w, out] of [[1.9, 1.85, -1], [8.9, 2.55, 1]]) {
      const yt = -3.2, yb = 2.9;
      if (blink) { c.strokeStyle = lash; c.lineWidth = 0.9; c.beginPath(); c.moveTo(ex - w, 0.8); c.quadraticCurveTo(ex, 2, ex + w, 0.8); c.stroke(); continue; }
      const shape = () => { c.beginPath(); c.moveTo(ex - w, -0.4); c.bezierCurveTo(ex - w * 0.6, yt, ex + w * 0.6, yt, ex + w, -0.7); c.lineTo(ex + w * 0.85, 1.2); c.quadraticCurveTo(ex, yb + 0.5, ex - w * 0.85, 1.4); c.closePath(); };
      shape(); c.fillStyle = '#fdf9f6'; c.fill();
      c.save(); shape(); c.clip();
      // a tall iris, dark at the top and glowing toward the bottom, and a big pupil
      const g = c.createLinearGradient(0, yt, 0, yb);
      g.addColorStop(0, shade(ic, -0.6)); g.addColorStop(0.45, ic); g.addColorStop(1, mix(ic, '#ffffff', 0.5));
      c.beginPath(); c.ellipse(ex + 0.25, 0.1, w * 0.64, 3.2, 0, 0, Math.PI * 2); c.fillStyle = g; c.fill();
      c.beginPath(); c.ellipse(ex + 0.25, -0.2, w * 0.27, 1.45, 0, 0, Math.PI * 2); c.fillStyle = shade(ic, -0.72); c.fill();
      c.fillStyle = 'rgba(70,30,60,.22)'; c.fillRect(ex - w, yt - 1, w * 2, 1.9);       // the lid's shadow
      c.restore();
      c.fillStyle = '#ffffff';
      c.beginPath(); c.ellipse(ex - 0.55, -1.1, 0.9, 1.1, 0, 0, Math.PI * 2); c.fill();
      c.beginPath(); c.arc(ex + 1, 1.6, 0.42, 0, Math.PI * 2); c.fill();
      // the upper lash line, thick with a flick at the outer corner, and a short soft lower lash
      // thin at the inner corner, heavy toward the outer one (an even line across both eyes reads as glasses)
      c.strokeStyle = lash; c.lineWidth = 0.55;
      c.beginPath(); c.moveTo(ex - w, -0.4); c.bezierCurveTo(ex - w * 0.6, yt, ex + w * 0.6, yt, ex + w, -0.7); c.stroke();
      c.lineWidth = 1.35; c.beginPath();
      if (out > 0) { c.moveTo(ex - w * 0.15, yt + 0.55); c.bezierCurveTo(ex + w * 0.4, yt + 0.4, ex + w * 0.8, yt + 1, ex + w, -0.7); }
      else { c.moveTo(ex + w * 0.15, yt + 0.55); c.bezierCurveTo(ex - w * 0.4, yt + 0.4, ex - w * 0.8, yt + 1, ex - w, -0.4); }
      c.stroke();
      const ox = out > 0 ? ex + w : ex - w, oy = out > 0 ? -0.7 : -0.4;
      c.lineWidth = 0.9; c.beginPath(); c.moveTo(ox, oy); c.lineTo(ox + out * 0.9, oy - (fem ? 1.1 : 0.6)); c.stroke();
      c.strokeStyle = rgba(lash, 0.55); c.lineWidth = 0.5;
      c.beginPath(); c.moveTo(ex + out * w * 0.85, out > 0 ? 1.2 : 1.4); c.quadraticCurveTo(ex + out * w * 0.3, yb + 0.5, ex - out * w * 0.2, yb + 0.35); c.stroke();
    }
    c.strokeStyle = rgba(shade(skin, -0.38), 0.85); c.lineWidth = 0.6;
    c.beginPath(); c.moveTo(6.6, 2.4); c.lineTo(6.1, 3.6); c.stroke();                     // the nose: a shadow tick
    if (o.talking && Math.sin(t * 14) > 0) {
      c.beginPath(); c.moveTo(4.4, 5.6); c.quadraticCurveTo(5.6, 5.3, 6.8, 5.6); c.quadraticCurveTo(5.6, 7.6, 4.4, 5.6); c.fillStyle = '#8a3a48'; c.fill();
    } else { c.strokeStyle = '#7a3a44'; c.lineWidth = 0.6; c.beginPath(); c.moveTo(4.6, 5.8); c.quadraticCurveTo(5.6, 6.3, 6.6, 5.7); c.stroke(); }
    c.fillStyle = 'rgba(255,120,130,.22)';
    for (const [cx, cy] of [[0.2, 3.6], [10.2, 3.4]]) { c.beginPath(); c.ellipse(cx, cy, 1.8, 0.8, 0, 0, Math.PI * 2); c.fill(); }
  }
  // anime hair over the usual cut (head frame): the shine ring, and from the front a fringe of pointed locks
  const ANIME_FRINGE = new Set(['fringe', 'messy', 'pixie']);
  function drawAnimeHair(c, look, front, hair, hairHi, fillS) {
    const style = look.hairStyle || 'short';
    if (style === 'bald' || style === 'buzz') return;
    const cx = front ? -1 : 0;
    c.strokeStyle = rgba(mix(hairHi, '#ffffff', 0.5), 0.55); c.lineWidth = 1.5;
    c.beginPath(); c.arc(cx, -1.5, 10.6, Math.PI * 1.16, Math.PI * 1.62); c.stroke();
    c.strokeStyle = 'rgba(255,255,255,.5)'; c.lineWidth = 0.6;
    c.beginPath(); c.arc(cx, -1.5, 10.6, Math.PI * 1.22, Math.PI * 1.4); c.stroke();
    if (!front || (SHORT_CUTS.includes(style) && !ANIME_FRINGE.has(style))) return;
    // filled up into the hair, outlined only down the two sides, so each lock grows out of the fringe without a seam
    for (const [x0, x1, tip, ty] of [[-2.5, 2.5, 0.6, -1.4], [2, 6.6, 4.6, -2.4], [6, 10.6, 9.4, -1.8]]) {
      const lock = () => { c.beginPath(); c.moveTo(x0, -6.4); c.quadraticCurveTo(tip - 0.6, -4, tip, ty); c.quadraticCurveTo(tip + 0.8, -4.2, x1, -6.6); };
      lock(); c.lineTo(x1, -8); c.lineTo(x0, -8); c.closePath(); c.fillStyle = hair; c.fill();
      lock(); c.strokeStyle = EDGE_ANIME; c.lineWidth = 0.6; c.stroke();
    }
  }
  // an animal look in the anime style: its ears on top of the head, in its fur colour
  function drawKemonoEars(c, kind, fur, fillS) {
    const A = ANIMAL[kind], col = A.earCol || fur, inner = A.inner || shade(fur, 0.35);
    const tri = (p, fill, stroke = true) => { c.beginPath(); c.moveTo(p[0], p[1]); c.lineTo(p[2], p[3]); c.lineTo(p[4], p[5]); c.closePath(); if (stroke) fillS(fill); else { c.fillStyle = fill; c.fill(); } };
    if (A.ears === 'cat' || A.ears === 'dog' || A.ears === 'fox') {
      const h = A.ears === 'fox' ? -21 : -19;
      tri([-10, -8.5, -8.4, h, -3.4, -12], col); tri([10, -8.5, 8.4, h, 3.4, -12], col);
      tri([-8.6, -10, -7.9, h + 3, -5, -12], inner, false); tri([8.6, -10, 7.9, h + 3, 5, -12], inner, false);
    } else if (A.ears === 'round') {
      for (const x of [-7.8, 7.8]) { c.beginPath(); c.arc(x, -12.2, 3.8, 0, Math.PI * 2); fillS(col); c.beginPath(); c.arc(x, -12.2, 1.9, 0, Math.PI * 2); c.fillStyle = A.patches ? '#3d3a44' : inner; c.fill(); }
    } else if (A.ears === 'long') {
      for (const [x, rot] of [[-3.8, -0.2], [3.8, 0.2]]) {
        c.beginPath(); c.ellipse(x, -21, 2.7, 8.4, rot, 0, Math.PI * 2); fillS(col);
        c.beginPath(); c.ellipse(x, -20.4, 1.3, 6, rot, 0, Math.PI * 2); c.fillStyle = A.inner; c.fill();
      }
    }
  }

  // ARC-7 armour on the torso (body units, clipped to it): V chest plates with ribs, the core light, a segmented belly; the back: spine and vents
  function drawArmor(c, front, T, W, glow, ga) {
    const { plate, mid, dark } = RB;
    const poly = (pts, col) => { c.beginPath(); c.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]); c.closePath(); c.fillStyle = col; c.fill(); };
    const line = (x0, y0, x1, y1, col, w) => { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); };
    if (!front) {
      poly([-4.4, T - 0.8, 4.4, T - 0.8, 3.8, T + 1.4, -3.8, T + 1.4], dark);
      rr(c, -1.5, T + 1.5, 3, W - T - 1, 1); c.fillStyle = dark; c.fill();
      c.fillStyle = mid;
      for (let y = T + 2.6; y < W - 0.5; y += 2.5) { rr(c, -2.6, y, 5.2, 1.4, 0.6); c.fill(); }
      poly([-6.8, T + 2, -2.6, T + 2.6, -2.8, T + 9.5, -6.2, T + 8.2], mid);
      poly([6.8, T + 2, 2.6, T + 2.6, 2.8, T + 9.5, 6.2, T + 8.2], mid);
      for (const y of [T + 3.6, T + 5, T + 6.4]) { line(-5.8, y, -3.6, y + 0.3, dark, 0.5); line(5.8, y, 3.6, y + 0.3, dark, 0.5); }
      return;
    }
    const cx = 0.9;
    poly([-3.6, T - 0.6, 5.4, T - 0.6, 6.2, T + 1.2, -4.4, T + 1.2], dark);
    poly([-6.8, T + 1.6, cx - 1.4, T + 3, cx - 1.4, T + 10.4, cx - 4.4, T + 12.8, -6.4, T + 10.6], mid);
    poly([7.6, T + 1.6, cx + 1.4, T + 3, cx + 1.4, T + 10.4, cx + 4.4, T + 12.8, 7.2, T + 10.6], mid);
    for (const [y, k] of [[4.6, 0], [7, 0.3], [9.2, 0.6]]) { line(-5.8 + k, T + y, cx - 2, T + y + 0.8, dark, 0.55); line(7 - k, T + y, cx + 2, T + y + 0.8, dark, 0.55); }
    poly([cx - 1, T + 1.4, cx + 1, T + 1.4, cx + 1, T + 11.6, cx, T + 13, cx - 1, T + 11.6], shade(plate, 0.06));
    rr(c, cx - 3.4, T + 12.6, 6.8, W - T - 12, 1.2); c.fillStyle = dark; c.fill();
    c.fillStyle = mid;
    for (let y = T + 13.2; y < W - 0.4; y += 2.1) { const n = y > T + 15 ? 0.6 : 0; rr(c, cx - 4.4 + n, y, 8.8 - n * 2, 1.4, 0.6); c.fill(); }
    c.beginPath(); c.arc(cx, T + 5.6, 2.3, 0, Math.PI * 2); c.fillStyle = dark; c.fill();
    const g = c.createRadialGradient(cx, T + 5.6, 0, cx, T + 5.6, 3.6);
    g.addColorStop(0, rgba(mix(glow, '#ffffff', 0.55), ga)); g.addColorStop(0.4, rgba(glow, ga)); g.addColorStop(1, rgba(glow, 0));
    c.fillStyle = g; c.beginPath(); c.arc(cx, T + 5.6, 3.6, 0, Math.PI * 2); c.fill();
  }
  // the ARC-7 helmet in the head frame (radius 11.6, the face toward +x): crest, fins, a face plate under a V brow, slanted light eyes, a speaker grille
  function drawRobotHead(c, front, glow, ga, t, o, fillS) {
    const { plate, mid, dark } = RB;
    const poly = (pts, col) => { c.beginPath(); c.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]); c.closePath(); c.fillStyle = col; c.fill(); };
    rr(c, front ? -12.4 : 9.8, -3, 2.6, 7, 1); c.fillStyle = dark; c.fill();     // the ear vent
    const helm = () => {
      c.beginPath(); c.moveTo(0.4, -13.4);
      c.bezierCurveTo(7.6, -13.2, 12.2, -8, 11.9, -1); c.bezierCurveTo(11.7, 4.6, 9.4, 9.6, 5, 12); c.lineTo(-0.6, 12);
      c.bezierCurveTo(-6.6, 10.4, -11.6, 6, -11.8, -0.4); c.bezierCurveTo(-11.9, -8, -7, -13.4, 0.4, -13.4); c.closePath();
    };
    helm(); fillS(plate);
    c.save(); helm(); c.clip();
    c.fillStyle = 'rgba(30,34,42,.3)'; c.beginPath(); c.ellipse(front ? -11.5 : 11, 2, 6.5, 14, 0, 0, Math.PI * 2); c.fill();
    c.restore();
    const cx = front ? 2.6 : 0;                                                   // the crest turns with the face
    poly([cx - 0.9, -13.6, cx + 0.9, -13.6, cx + 0.7, -5, cx - 0.7, -5], 'rgba(255,255,255,.42)');
    poly([-6.8, -11, -10.4, -4, -8.6, -1, -6, -7], mid);
    if (!front) {
      poly([6.8, -11, 10.4, -4, 8.6, -1, 6, -7], mid);
      c.strokeStyle = dark; c.lineWidth = 0.7; c.beginPath();
      for (const y of [2, 4.2, 6.4]) { c.moveTo(-4.6, y); c.lineTo(4.6, y); }
      c.stroke();
      return;
    }
    poly([-1.2, -3.6, 11.4, -3.6, 11.8, 2.2, 9.2, 8.6, 4.8, 10.8, 0.4, 8.8, -1.8, 2.4], mid);
    poly([-1.8, -4.8, 5.4, -1.8, 12, -5, 11.8, -2.6, 5.4, 0.4, -1.6, -2.6], plate);
    const blink = !REDUCED && (Math.floor(t * 10 + (o.seed || 0)) % 37 === 0);
    const eyes = () => {
      c.beginPath();
      c.moveTo(0.6, -0.6); c.lineTo(4.6, 0.7); c.lineTo(4.1, 2); c.lineTo(0.9, 0.9); c.closePath();
      c.moveTo(10.8, -0.7); c.lineTo(6.6, 0.7); c.lineTo(7.1, 2); c.lineTo(10.6, 0.9); c.closePath();
    };
    c.save(); c.shadowColor = glow; c.shadowBlur = 6; eyes(); c.fillStyle = rgba(glow, blink ? 0.3 : ga); c.fill(); c.restore();
    rr(c, 3, 5, 5.4, 2.6, 0.6); c.fillStyle = dark; c.fill();
    c.strokeStyle = o.talking && Math.sin(t * 14) > 0 ? rgba(glow, ga) : mid; c.lineWidth = 0.55; c.beginPath();
    for (const x of [3.9, 5, 6.1, 7.2]) { c.moveTo(x, 5.4); c.lineTo(x, 7.2); }
    c.stroke();
    c.strokeStyle = dark; c.lineWidth = 0.6; c.beginPath(); c.moveTo(0.2, 4.4); c.lineTo(2.2, 8.6); c.moveTo(11.2, 4); c.lineTo(9.4, 8.2); c.stroke();
  }
  // the change between person and robot (m 0..1, the form switches at 0.5): a column of light, a ring sweeping up, a flash and sparks
  function drawMorph(c, px, py, m, glow) {
    const a = Math.sin(Math.PI * clamp(m, 0, 1));
    if (a <= 0.01) return;
    const H = 70, hot = mix(glow, '#ffffff', 0.45);
    c.save();
    c.globalCompositeOperation = 'lighter';
    const g = c.createLinearGradient(0, py, 0, py - H);
    g.addColorStop(0, rgba(glow, 0.5 * a)); g.addColorStop(0.6, rgba(glow, 0.18 * a)); g.addColorStop(1, rgba(glow, 0));
    c.fillStyle = g; c.beginPath(); c.ellipse(px, py - H / 2, 15, H / 2, 0, 0, Math.PI * 2); c.fill();
    c.strokeStyle = rgba(hot, 0.9 * a); c.lineWidth = 1.6;
    c.beginPath(); c.ellipse(px, py - 4 - (H - 8) * m, 13, 4.2, 0, 0, Math.PI * 2); c.stroke();
    c.strokeStyle = rgba(glow, 0.5 * a); c.lineWidth = 0.8;
    c.beginPath(); c.ellipse(px, py, 15 * (0.6 + m * 0.6), 5 * (0.6 + m * 0.6), 0, 0, Math.PI * 2); c.stroke();
    const f = Math.max(0, 1 - Math.abs(m - 0.5) * 7);
    if (f > 0) {
      const r = c.createRadialGradient(px, py - 34, 0, px, py - 34, 34);
      r.addColorStop(0, `rgba(255,255,255,${0.85 * f})`); r.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = r; c.fillRect(px - 34, py - 68, 68, 68);
    }
    c.fillStyle = rgba(hot, a);
    for (let i = 0; i < 9; i++) {
      const k = (m * 1.6 + i * 0.137) % 1, ang = i * 2.39;
      c.beginPath(); c.arc(px + Math.cos(ang) * (8 + (i % 3) * 3), py - 6 - k * 62, 0.9 + (i % 2) * 0.5, 0, Math.PI * 2); c.fill();
    }
    c.restore();
  }
  // a tailored jacket over a white shirt (body units, already clipped to the torso; the chest centre is at x ≈ 0.9)
  // men: a tie in the person's colour; women: an open blouse with a pin in it on the lapel
  function drawSuit(c, front, T, W, suit, accent, fem) {
    const dk = shade(suit, -0.32), lt = shade(suit, 0.14);
    const poly = (pts, col) => { c.beginPath(); c.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]); c.closePath(); c.fillStyle = col; c.fill(); };
    const line = (x0, y0, x1, y1, col, w) => { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); };
    if (!front) {
      poly([-4.6, T - 1, 4.6, T - 1, 4, T + 1.4, -4, T + 1.4], dk);              // the collar
      c.fillStyle = '#f1f1ef'; c.fillRect(-2.6, T - 1.2, 5.2, 0.8);              // shirt collar above it
      line(0, T + 9, 0, W + 1, dk, 0.6);                                         // centre back seam
      line(-6.4, T + 2, -5.8, W, rgba(dk, 0.5), 0.5); line(6.4, T + 2, 5.8, W, rgba(dk, 0.5), 0.5);
      return;
    }
    const v = fem ? T + 8.4 : T + 9.4;                                           // where the lapels meet
    poly(fem ? [-2.8, T - 0.4, 4.6, T - 0.4, 0.9, v + 0.6] : [-2.4, T - 0.4, 4.2, T - 0.4, 0.9, v + 0.6], fem ? '#f7f2e9' : '#eef2f7');
    if (fem) {
      c.beginPath(); c.moveTo(-1.2, T - 0.4); c.quadraticCurveTo(0.9, T + 3.6, 3, T - 0.4); c.fillStyle = 'rgba(0,0,0,.06)'; c.fill();   // the blouse neckline
    } else {
      poly([-1.2, T - 0.2, 3, T - 0.2, 2.1, T + 1.6, -0.3, T + 1.6], '#e1e7ef');   // shirt collar
      poly([0.2, T + 0.4, 1.6, T + 0.4, 1.3, T + 2.1, 0.5, T + 2.1], shade(accent, -0.18));   // the knot
      poly([0.5, T + 2.1, 1.3, T + 2.1, 2, v + 0.4, 0.9, v + 2, -0.2, v + 0.4], accent);
      line(0.9, T + 2.4, 1.2, v, rgba(shade(accent, 0.35), 0.5), 0.35);         // the tie's sheen
    }
    // lapels: a notch at the collar, darker than the cloth
    poly([-2.8, T - 0.6, 0.9, v, -0.8, v - 2.6, -4.2, T + 3.4, -5, T + 1.2], dk);
    poly([4.6, T - 0.6, 0.9, v, 2.6, v - 2.6, 6, T + 3.4, 6.8, T + 1.2], dk);
    line(-2.6, T - 0.2, 0.8, v - 0.4, rgba(lt, 0.7), 0.4);                       // light catches the near edge
    // the closing line down the front, buttons and pocket flaps
    line(0.9, v, 1.5, W + 1, dk, 0.6);
    c.fillStyle = dk; for (const y of fem ? [v + 2.6] : [v + 2.4, v + 5.6]) { c.beginPath(); c.arc(1.25, y, 0.55, 0, Math.PI * 2); c.fill(); }
    line(-5.6, W - 4.4, -2, W - 4.6, dk, 0.6); line(3.8, W - 4.6, 6.4, W - 4.4, dk, 0.6);
    if (fem) { c.beginPath(); c.arc(-2.4, T + 4.2, 0.95, 0, Math.PI * 2); c.fillStyle = accent; c.fill(); c.beginPath(); c.arc(-2.6, T + 3.9, 0.35, 0, Math.PI * 2); c.fillStyle = 'rgba(255,255,255,.7)'; c.fill(); }
    else poly([3.6, T + 4.2, 5.6, T + 4, 5, T + 3.1, 4.4, T + 3.5], '#f4f2ec');  // a folded pocket square
  }

  // muted colours for ties, scarves, lanyards and bags, picked per person
  const ACCENTS = ['#7a2836', '#2f4f7a', '#3d6b4f', '#8a5a2b', '#5b3f7a', '#2f6b6b'];

  // around the neck, over the torso (body units: T is the shoulder line)
  function drawNeckwear(c, kind, outfit, front, T, accent, fillS) {
    if (kind === 'scarf') {
      rr(c, -5.8, T - 2.8, 11.6, 4.4, 2); fillS(accent);
      if (front) {
        c.save(); c.translate(3.6, T + 1); c.rotate(0.12); rr(c, -1.6, 0, 3.4, 10, 1.2); fillS(shade(accent, -0.1)); c.restore();
        c.strokeStyle = rgba(shade(accent, 0.35), 0.6); c.lineWidth = 0.5; c.beginPath();
        for (let x = -4.6; x < 5; x += 1.6) { c.moveTo(x, T - 2.4); c.lineTo(x + 0.4, T + 1.2); }
        c.stroke();
      }
      return;
    }
    if (!front) {
      if (kind === 'lanyard' || kind === 'necklace') { c.strokeStyle = kind === 'necklace' ? '#d8b25a' : accent; c.lineWidth = 0.8; c.beginPath(); c.moveTo(-3.4, T + 0.6); c.quadraticCurveTo(0, T + 1.6, 3.4, T + 0.6); c.stroke(); }
      return;
    }
    if (kind === 'tie' && outfit !== 'blazer') {
      c.fillStyle = shade(accent, -0.1);
      c.beginPath(); c.moveTo(0, T + 0.6); c.lineTo(2.4, T + 0.6); c.lineTo(1.9, T + 2.4); c.lineTo(0.5, T + 2.4); c.closePath(); c.fill();
      c.beginPath(); c.moveTo(0.5, T + 2.4); c.lineTo(1.9, T + 2.4); c.lineTo(2.6, T + 13.5); c.lineTo(1.2, T + 15.2); c.lineTo(-0.2, T + 13.5); c.closePath(); fillS(accent);
    }
    if (kind === 'bowtie') {
      c.beginPath(); c.moveTo(1.2, T + 1.6); c.lineTo(-2, T + 0.2); c.lineTo(-2, T + 3); c.closePath(); c.moveTo(1.2, T + 1.6); c.lineTo(4.4, T + 0.2); c.lineTo(4.4, T + 3); c.closePath(); fillS(accent);
      c.beginPath(); c.arc(1.2, T + 1.6, 0.9, 0, Math.PI * 2); fillS(shade(accent, -0.2));
    }
    if (kind === 'lanyard') {
      c.strokeStyle = accent; c.lineWidth = 0.9;
      c.beginPath(); c.moveTo(-3.6, T + 0.2); c.lineTo(1.2, T + 9.2); c.moveTo(5.6, T + 0.2); c.lineTo(1.2, T + 9.2); c.stroke();
      rr(c, -0.6, T + 9, 3.8, 4.8, 0.6); fillS('#f4f4f2');
      c.fillStyle = accent; c.fillRect(-0.6, T + 9, 3.8, 1.2);
      c.fillStyle = 'rgba(40,40,60,.35)'; c.fillRect(0, T + 11.2, 2.6, 0.5); c.fillRect(0, T + 12.2, 1.8, 0.5);
    }
    if (kind === 'necklace') {
      c.strokeStyle = '#d8b25a'; c.lineWidth = 0.6;
      c.beginPath(); c.arc(1, T - 2.4, 4.3, 0.18 * Math.PI, 0.82 * Math.PI); c.stroke();
      c.beginPath(); c.arc(1, T + 1.9, 0.8, 0, Math.PI * 2); c.fillStyle = '#e9cf7a'; c.fill();
    }
  }

  // stubble, moustache and beards, in head units (the face looks toward +x; chin = where the chin points)
  function drawFacial(c, kind, front, chin, hair, head) {
    if (kind === 'none') return;
    const col = shade(hair, -0.1);
    c.save(); head(); c.clip();
    if (kind === 'stubble') {
      c.fillStyle = rgba(col, 0.17);
      c.beginPath(); c.ellipse(front ? chin * 0.7 + 0.5 : 0, front ? 9.6 : 9.8, 11.2, front ? 5 : 4, 0, 0, Math.PI * 2); c.fill();
    }
    if (kind === 'beard') {
      c.fillStyle = col;
      c.beginPath();
      if (front) {
        c.moveTo(-13, 0.4); c.lineTo(-10.6, 0.4); c.quadraticCurveTo(-2, 6.2, 3, 4.5); c.quadraticCurveTo(7.6, 3.6, 12, 0.4); c.lineTo(13, 0.4); c.lineTo(13, 14); c.lineTo(-13, 14); c.closePath();
        c.ellipse(5.6, 6.4, 2.5, 1.4, 0, 0, Math.PI * 2);   // the mouth stays clear
        c.fill('evenodd');
      } else { c.ellipse(0, 9.6, 12, 4.6, 0, 0, Math.PI * 2); c.fill(); }
    }
    c.restore();
    if (!front) return;
    if (kind === 'mustache' || kind === 'goatee' || kind === 'beard') {
      c.fillStyle = col;
      c.beginPath(); c.moveTo(3, 5.3); c.quadraticCurveTo(5.6, 3.7, 8.2, 5.1); c.quadraticCurveTo(5.6, 6, 3, 5.3); c.closePath(); c.fill();
    }
    if (kind === 'goatee') { c.fillStyle = col; c.beginPath(); c.ellipse(chin + 0.8, 10.3, 2.3, 1.8, 0, 0, Math.PI * 2); c.fill(); }
  }

  // glasses over the eyes (head units, front view only; from behind the frames don't show)
  function drawEyewear(c, kind, front) {
    if (kind === 'none' || !front) return;
    const frame = '#1e1a28';
    c.lineWidth = 1.1; c.strokeStyle = frame;
    if (kind === 'round') {
      c.fillStyle = 'rgba(190,225,255,.25)';
      for (const x of [2.8, 8.4]) { c.beginPath(); c.arc(x, 0.3, 2.5, 0, Math.PI * 2); c.fill(); c.stroke(); }
      c.beginPath(); c.moveTo(5.3, 0); c.quadraticCurveTo(5.6, -0.6, 5.9, 0); c.moveTo(0.3, 0); c.lineTo(-8, -0.6); c.stroke();
      return;
    }
    if (kind === 'sunglasses') {
      c.fillStyle = 'rgba(18,20,28,.92)';
      rr(c, 0.1, -2.2, 5, 4.6, 1.8); c.fill(); c.stroke();
      rr(c, 5.9, -2.2, 5, 4.6, 1.8); c.fill(); c.stroke();
      c.strokeStyle = 'rgba(255,255,255,.35)'; c.lineWidth = 0.6;
      c.beginPath(); c.moveTo(1.2, -1.2); c.lineTo(2.6, -1.4); c.moveTo(7, -1.2); c.lineTo(8.4, -1.4); c.stroke();
      c.strokeStyle = frame; c.lineWidth = 1.1; c.beginPath(); c.moveTo(5.1, -0.6); c.lineTo(5.9, -0.6); c.moveTo(0.1, -0.8); c.lineTo(-8, -1); c.stroke();
      return;
    }
    c.fillStyle = 'rgba(190,225,255,.25)';
    if (kind === 'half') { c.strokeStyle = 'rgba(30,26,40,.55)'; c.lineWidth = 0.6; }
    rr(c, 0.4, -2, 4.6, 4.8, 1.6); c.fill(); c.stroke();
    rr(c, 6, -2, 4.6, 4.8, 1.6); c.fill(); c.stroke();
    c.strokeStyle = frame; c.lineWidth = kind === 'half' ? 1.6 : 1.1;
    if (kind === 'half') { c.beginPath(); c.moveTo(0.6, -2); c.lineTo(4.8, -2); c.moveTo(6.2, -2); c.lineTo(10.4, -2); c.stroke(); c.lineWidth = 1.1; }
    c.beginPath(); c.moveTo(5, 0); c.lineTo(6, 0); c.moveTo(0.4, -0.5); c.lineTo(-8, -1); c.stroke();
  }

  // details on the torso (already clipped to it)
  function drawOutfit(c, kind, front, by, shirt) {
    const top = by - 29.5, bot = by - 11;
    const dk = shade(shirt, -0.28), lt = shade(shirt, 0.4);
    const line = (x0, y0, x1, y1, col, w = 1) => { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); };
    const collar = (col) => {
      c.fillStyle = col;
      c.beginPath(); c.moveTo(-3.2, top); c.lineTo(1, top + 3); c.lineTo(-1.2, top + 4.6); c.closePath(); c.fill();
      c.beginPath(); c.moveTo(5.2, top); c.lineTo(1, top + 3); c.lineTo(3.2, top + 4.6); c.closePath(); c.fill();
    };
    if (kind === 'plaid') {
      c.fillStyle = rgba(dk, 0.45);
      for (let x = -9; x < 9; x += 4.2) c.fillRect(x, top, 1.6, 19);
      for (let y = top + 1.5; y < bot; y += 4.2) c.fillRect(-9, y, 18, 1.6);
      c.fillStyle = rgba(lt, 0.35);
      for (let x = -7.2; x < 9; x += 4.2) c.fillRect(x, top, 0.5, 19);
    }
    if (!front) {
      if (kind === 'blazer') line(0, by - 16, 0, bot, dk, 0.9);
      if (kind === 'shirt' || kind === 'plaid') { c.fillStyle = lt; c.fillRect(-5, top, 10, 1.6); }
      if (kind === 'sweater') { c.fillStyle = dk; c.fillRect(-9, bot - 2.4, 18, 2.4); }
      return;
    }
    switch (kind) {
      case 'tee':
        c.fillStyle = shade(shirt, 0.3); c.fillRect(-3, top, 6, 2.2);
        break;
      case 'hoodie':
        line(0, top + 1, -0.4, by - 21, '#f2f2f0', 0.9); line(3.2, top + 1, 3.6, by - 21, '#f2f2f0', 0.9);
        c.fillStyle = dk; rr(c, -4, by - 18.5, 10.5, 6.5, 3); c.fill();
        line(-9, bot - 1, 9, bot - 1, dk, 2);
        break;
      case 'shirt':
      case 'plaid':
        collar(kind === 'shirt' ? lt : shade(shirt, 0.2));
        line(1, top + 4, 1, bot, rgba(dk, 0.8), 0.8);
        c.fillStyle = kind === 'shirt' ? '#f4f4f2' : lt;
        for (let y = top + 7; y < bot - 1; y += 4) { c.beginPath(); c.arc(1.8, y, 0.55, 0, Math.PI * 2); c.fill(); }
        if (kind === 'shirt') { c.fillStyle = rgba(dk, 0.5); c.fillRect(3.5, by - 25, 3, 0.8); }   // pocket
        break;
      case 'blazer':
        c.fillStyle = '#f4f4f2';
        c.beginPath(); c.moveTo(-2.8, top); c.lineTo(4.8, top); c.lineTo(1, by - 19); c.closePath(); c.fill();
        c.fillStyle = '#b8323c';
        c.beginPath(); c.moveTo(0.3, top + 1.6); c.lineTo(1.7, top + 1.6); c.lineTo(2.2, by - 20.5); c.lineTo(1, by - 18.8); c.lineTo(-0.2, by - 20.5); c.closePath(); c.fill();
        line(-2.8, top, 0.6, by - 18.5, dk, 1.2); line(4.8, top, 1.4, by - 18.5, dk, 1.2);
        c.fillStyle = dk; c.beginPath(); c.arc(1, by - 15.5, 0.8, 0, Math.PI * 2); c.fill();
        break;
      case 'sweater':
        c.fillStyle = dk; c.beginPath(); c.ellipse(1, top, 5.2, 2.6, 0, 0, Math.PI); c.fill();
        c.fillStyle = rgba(lt, 0.45); c.fillRect(-9, by - 23.5, 18, 2.6);
        c.fillStyle = dk; c.fillRect(-9, bot - 2.6, 18, 2.6);
        c.strokeStyle = rgba(shade(shirt, -0.45), 0.6); c.lineWidth = 0.6; c.beginPath();
        for (let x = -8; x < 9; x += 1.6) { c.moveTo(x, bot - 2.6); c.lineTo(x, bot); }
        c.stroke();
        break;
      default:
    }
  }

  // short cuts with their own outline; the face looks toward +x in the front view, eyebrows sit at y ≈ -4.5
  const SHORT_CUTS = ['buzz', 'crew', 'quiff', 'slick', 'twoblock', 'fringe', 'pixie', 'messy', 'bald'];

  function drawShortCut(c, style, front, hy, hair, hairDk, hairHi, fillS) {
    const shine = (x, y, a) => { c.beginPath(); c.ellipse(x, hy + y, 5, 2, -0.3, 0, Math.PI * 2); c.fillStyle = rgba(hairHi, a); c.fill(); };
    const strands = (lines, col, w = 0.7) => {
      c.strokeStyle = col; c.lineWidth = w; c.lineCap = 'round'; c.beginPath();
      for (const [x1, y1, cx, cy, x2, y2] of lines) { c.moveTo(x1, hy + y1); c.quadraticCurveTo(cx, hy + cy, x2, hy + y2); }
      c.stroke();
    };
    // a cap that hugs the skull, used by buzz and the shaved sides of the two-block
    const cap = (col) => {
      c.beginPath();
      if (front) {
        c.moveTo(-11.7, hy + 3.4);
        c.bezierCurveTo(-12.5, hy - 8.2, -4, hy - 12.5, 2, hy - 12.2);
        c.bezierCurveTo(8, hy - 11.8, 11.8, hy - 8, 11.4, hy - 4.2);
        c.quadraticCurveTo(8, hy - 7.6, 3.5, hy - 7.4);
        c.quadraticCurveTo(-4, hy - 7, -7.6, hy + 3.6);
      } else {
        c.ellipse(-0.2, hy - 0.8, 11.8, 11.5, 0, Math.PI * 0.95, Math.PI * 2.05);
        c.quadraticCurveTo(0, hy + 6.4, -11.8, hy + 3);
      }
      c.closePath(); fillS(col);
    };
    // the usual back of the head; r grows the shape, nape is how low it reaches
    const back = (r = 0, nape = 9) => {
      c.beginPath(); c.ellipse(-0.3, hy - 1, 12.3 + r, 11.8 + r, 0, Math.PI * 0.94, Math.PI * 2.06);
      c.quadraticCurveTo(0, hy + nape, -12.2 - r, hy + 3);
      c.closePath(); fillS(hair);
    };
    if (style === 'bald') {
      c.beginPath(); c.ellipse(front ? -1.5 : 1, hy - 8.4, 4.6, 2, front ? -0.35 : 0.3, 0, Math.PI * 2); c.fillStyle = 'rgba(255,255,255,0.22)'; c.fill();
      return;
    }
    if (style === 'buzz') {
      cap(rgba(hair, 0.92));
      // stubble texture instead of a shine
      c.fillStyle = rgba(hairDk, 0.45);
      for (const [x, y] of front ? [[-8, -4], [-5, -8], [-1, -10], [4, -9.6], [8, -7.4], [-9.6, 0], [-3, -6]] : [[-7, -7], [-2, -10], [4, -9], [8, -4], [-8, 0], [0, -4], [6, 1]]) { c.beginPath(); c.arc(x, hy + y, 0.45, 0, Math.PI * 2); c.fill(); }
      return;
    }
    if (style === 'twoblock') {
      cap(rgba(hairDk, 0.6));                                    // shaved sides
      c.beginPath();
      if (front) {
        c.moveTo(-10.2, hy - 4.6);
        c.bezierCurveTo(-12.4, hy - 13, -3, hy - 16.6, 4, hy - 15);
        c.bezierCurveTo(10.6, hy - 13.8, 14, hy - 8.6, 12.8, hy - 3.4);
        c.lineTo(11.2, hy - 5.2); c.lineTo(10, hy - 3.8); c.lineTo(8.6, hy - 5.6); c.lineTo(7, hy - 4.4); c.lineTo(5.6, hy - 6.4);
        c.quadraticCurveTo(-1, hy - 8.4, -10.2, hy - 4.6);
      } else {
        c.ellipse(-0.3, hy - 2, 12.6, 12, 0, Math.PI * 0.98, Math.PI * 2.02);
        c.quadraticCurveTo(0, hy - 2.6, -12.6, hy - 1.6);
      }
      c.closePath(); fillS(hair);
      shine(front ? -1 : -3, front ? -11 : -8, 0.4);
      return;
    }
    if (front) {
      c.beginPath();
      c.moveTo(-12, hy + 4);
      if (style === 'crew') {
        c.bezierCurveTo(-14, hy - 9.4, -4, hy - 15.2, 3, hy - 14.6);
        c.bezierCurveTo(9.6, hy - 14, 12.8, hy - 9, 12, hy - 3.6);
        c.quadraticCurveTo(9, hy - 7.2, 4, hy - 7.2);
        c.quadraticCurveTo(-4, hy - 7, -8, hy + 3.4);
      } else if (style === 'quiff') {
        c.bezierCurveTo(-14.6, hy - 10, -5, hy - 16, 1, hy - 15.4);
        c.bezierCurveTo(6, hy - 18.2, 13.8, hy - 16, 13, hy - 7);
        c.quadraticCurveTo(12.6, hy - 4.2, 12, hy - 3);
        c.quadraticCurveTo(9.4, hy - 7.6, 4, hy - 7.6);
        c.quadraticCurveTo(-4, hy - 7.2, -8, hy + 3.4);
      } else if (style === 'slick') {
        c.bezierCurveTo(-14, hy - 9.4, -4, hy - 14.6, 3, hy - 13.8);
        c.bezierCurveTo(9.8, hy - 13.2, 12.8, hy - 9, 12.2, hy - 3.6);
        c.quadraticCurveTo(9, hy - 8.2, 3, hy - 8);
        c.quadraticCurveTo(-4, hy - 7.6, -8, hy + 3.4);
      } else if (style === 'fringe') {
        c.bezierCurveTo(-14.6, hy - 10, -3, hy - 16.4, 4, hy - 14.4);
        c.bezierCurveTo(11, hy - 12.6, 13.8, hy - 6.4, 12.8, hy - 2.4);
        c.lineTo(12, hy - 5.4);
        c.quadraticCurveTo(5, hy - 5.2, -1.2, hy - 5.6);
        c.quadraticCurveTo(-6, hy - 4, -8.2, hy + 3.6);
      } else if (style === 'pixie') {
        c.bezierCurveTo(-14, hy - 10, -3, hy - 16, 4, hy - 14.2);
        c.bezierCurveTo(11, hy - 13, 14.4, hy - 7, 12.6, hy - 1.8);
        c.quadraticCurveTo(10, hy - 3.4, 8, hy - 4.8);
        c.quadraticCurveTo(3, hy - 8.4, -2, hy - 6.8);
        c.quadraticCurveTo(-6, hy - 5, -8, hy + 2.6);
        c.lineTo(-9.4, hy + 7.6); c.lineTo(-10.6, hy + 4.4); c.lineTo(-11.8, hy + 7);
      } else {                                                   // messy
        c.bezierCurveTo(-15, hy - 10, -3, hy - 16.5, 5, hy - 13.5);
        c.bezierCurveTo(12, hy - 11, 13.4, hy - 4, 12.4, hy - 1.6);
        c.lineTo(10.6, hy - 4.6); c.lineTo(9, hy - 2.8); c.lineTo(7.4, hy - 5.6); c.lineTo(5.4, hy - 4.6);
        c.quadraticCurveTo(-3, hy - 6, -8, hy + 3);
      }
      c.closePath(); fillS(hair);
      if (style === 'messy') for (const [x, y, dx, dy] of [[-9, -9, -2.4, -2.6], [-4, -13.6, -1.2, -3], [2, -14, 1.4, -3], [7, -12, 3, -2.2]]) {
        c.beginPath(); c.moveTo(x - 2, hy + y + 1.4); c.lineTo(x + dx, hy + y + dy); c.lineTo(x + 2, hy + y + 0.4); c.closePath(); fillS(hair);
      }
      if (style === 'slick') {
        shine(1, -10.4, 0.5);
        strands([[10, -8.6, 4, -12.6, -6, -9.4], [11, -6, 3, -11, -9, -5.4], [8, -9, 0, -12.6, -10.4, -1]], rgba(hairDk, 0.75));
      } else if (style === 'quiff') {
        shine(5, -14.6, 0.45);
        strands([[12, -6, 12.2, -13.4, 4, -15], [9, -7.4, 8.6, -13, 0, -13.8]], rgba(hairDk, 0.6));
      } else if (style === 'fringe') {
        shine(-1, -11, 0.35);
        strands([[3, -12, 2.4, -8, 2, -5.8], [7, -11.4, 7, -8, 6.6, -5.6], [10.4, -9.6, 10.8, -7, 10.6, -5.6]], rgba(hairDk, 0.55));
      } else shine(-1, style === 'crew' ? -11 : -10, 0.35);
      return;
    }
    // back view: the face is turned away, its front is toward -x
    if (style === 'crew') back(-0.2, 6.6);
    else if (style === 'slick') {
      back(0, 7);
      strands([[-9, -7, 0, -12, 9, -6], [-10.4, -2, 0, -9.4, 10.6, -1], [-9, 2.4, 0, -3, 9.6, 3]], rgba(hairDk, 0.7));
    } else if (style === 'quiff') {
      c.beginPath(); c.ellipse(-4.6, hy - 10.4, 6.6, 3.8, -0.35, 0, Math.PI * 2); fillS(hair);   // the front lift peeks over the crown
      back(0, 6.8);
    } else if (style === 'pixie') {
      back(0.2, 8);
      c.beginPath(); c.moveTo(-5, hy + 5.6); c.quadraticCurveTo(-3.6, hy + 8, -2.4, hy + 8.4); c.quadraticCurveTo(-0.6, hy + 7.2, 0.6, hy + 8.6); c.quadraticCurveTo(2, hy + 7, 3, hy + 5.4); c.closePath(); c.fillStyle = hair; c.fill();
    } else if (style === 'messy') {
      for (const [x, y, dx, dy] of [[-8, -9, -2.4, -2.6], [-2, -12.4, -0.8, -3], [5, -11.4, 1.8, -2.8], [10, -5, 2.8, -1]]) {
        c.beginPath(); c.moveTo(x - 2, hy + y + 1.4); c.lineTo(x + dx, hy + y + dy); c.lineTo(x + 2, hy + y + 0.4); c.closePath(); fillS(hair);
      }
      back(0.3, 9);
    } else back(0, 8.4);                                         // fringe
    shine(-3, -7, 0.5);
  }

  function drawHair(c, look, front, hy, hair, hairDk, hairHi, fillS) {
    const style = look.hairStyle || 'short';
    if (SHORT_CUTS.includes(style)) return drawShortCut(c, style, front, hy, hair, hairDk, hairHi, fillS);
    if (front) {
      if (style === 'bob') { c.beginPath(); c.ellipse(-9.5, hy + 2, 5, 9, 0.15, 0, Math.PI * 2); fillS(hairDk); }
      if (style === 'curly') for (const [x, y, r] of [[-10, -3, 4], [-11, 3, 3.6], [-7, -10, 4.4], [-1, -13, 4.6], [6, -12.5, 4.4], [11, -6, 3.8]]) { c.beginPath(); c.arc(x, hy + y, r, 0, Math.PI * 2); fillS(hair); }
      c.beginPath();
      c.moveTo(-12.2, hy + 5);
      c.bezierCurveTo(-15, hy - 10, -3, hy - 16.5, 5, hy - 13.5);
      if (style === 'side') {
        c.bezierCurveTo(12, hy - 11, 14, hy - 3, 12.6, hy + 1);
        c.quadraticCurveTo(8, hy - 6, 1, hy - 5.5);
        c.quadraticCurveTo(-5, hy - 5, -8, hy + 3);
      } else {
        c.bezierCurveTo(12, hy - 11, 13.4, hy - 4, 12.4, hy - 1.6);
        c.quadraticCurveTo(10.5, hy - 5.8, 5, hy - 5.6);
        c.quadraticCurveTo(-3, hy - 5.8, -8, hy + 3);
      }
      c.closePath();
      fillS(hair);
      c.beginPath(); c.ellipse(-1, hy - 10, 5, 2, -0.3, 0, Math.PI * 2); c.fillStyle = rgba(hairHi, 0.35); c.fill();
      if (style === 'spiky') for (const [a, b, d] of [[-9, -6, -2], [-3, 0.5, 4], [3, 7, 10]]) {
        c.beginPath(); c.moveTo(a, hy - 11); c.quadraticCurveTo(b - 1, hy - 14, b, hy - 16.2); c.quadraticCurveTo(b + 1.5, hy - 13.5, d, hy - 12); c.closePath(); fillS(hair);
      }
      if (style === 'bun') { c.beginPath(); c.arc(-3, hy - 15, 5, 0, Math.PI * 2); fillS(hair); }
      if (style === 'bob') { c.beginPath(); c.ellipse(11.4, hy + 1, 2.8, 7, -0.1, 0, Math.PI * 2); fillS(hair); }
      if (style === 'long') { c.beginPath(); c.moveTo(10.5, hy - 2); c.quadraticCurveTo(13.5, hy + 8, 11, hy + 14); c.lineTo(8.6, hy + 9); c.closePath(); fillS(hair); }
      if (style === 'ponytail') { c.beginPath(); c.arc(-10.5, hy - 5, 2, 0, Math.PI * 2); c.fillStyle = '#ff6b81'; c.fill(); }
    } else {
      if (style === 'bun') { c.beginPath(); c.arc(-1, hy - 14, 5.2, 0, Math.PI * 2); fillS(hair); }
      if (style === 'spiky') for (const [a, b, d] of [[-10, -7, -3], [-3, 0, 3], [3, 7, 10]]) {
        c.beginPath(); c.moveTo(a, hy - 10); c.quadraticCurveTo(b - 1, hy - 13, b, hy - 15.4); c.quadraticCurveTo(b + 1.5, hy - 12.5, d, hy - 11); c.closePath(); fillS(hair);
      }
      const big = style === 'bob' || style === 'curly';
      c.beginPath(); c.ellipse(-0.3, hy - 1, big ? 13.2 : 12.3, big ? 12.8 : 11.8, 0, Math.PI * 0.94, Math.PI * 2.06);
      c.quadraticCurveTo(0, hy + 9, -12.2, hy + 3);
      c.closePath(); fillS(hair);
      if (style === 'curly') for (const [x, y] of [[-9, -6], [-3, -11], [4, -10], [9, -4], [-6, 2], [6, 3]]) { c.beginPath(); c.arc(x, hy + y, 3.4, 0, Math.PI * 2); c.fillStyle = rgba(hairHi, 0.35); c.fill(); }
      c.beginPath(); c.ellipse(-3, hy - 7, 5, 2.2, -0.4, 0, Math.PI * 2); c.fillStyle = rgba(hairHi, 0.5); c.fill();
      if (style === 'long') { rr(c, -10.5, hy + 4, 21, 15, 6); fillS(hair); }
      if (style === 'ponytail') {
        c.beginPath(); c.arc(-0.5, hy - 2, 2, 0, Math.PI * 2); c.fillStyle = '#ff6b81'; c.fill();
        c.beginPath(); c.moveTo(-2.5, hy); c.quadraticCurveTo(-4.5, hy + 9, -1, hy + 15); c.quadraticCurveTo(2.5, hy + 9, 1.5, hy); c.closePath(); fillS(hair);
      }
    }
  }

  // headwear and things in the ears (glasses moved to drawEyewear; an old look's acc 'glasses' is drawn there)
  function drawAccessory(c, look, front, hy, shirt, fillS, stroke, accent = '#7a2836', mochi = false) {
    const acc = look.acc || 'none';
    if (acc === 'earbuds') {
      const ex = front ? -9.9 : 9.9;
      c.beginPath(); c.ellipse(ex, hy + 1.6, 1.5, 1.7, 0, 0, Math.PI * 2); fillS('#f2f3f5');
      c.strokeStyle = '#e4e6ea'; c.lineWidth = 1.1; c.beginPath(); c.moveTo(ex, hy + 3); c.lineTo(ex + (front ? -0.2 : 0.2), hy + 6); c.stroke();
    }
    if (acc === 'beret') {
      const col = '#3a2f3f';
      c.beginPath(); c.ellipse(1.5, hy - 9.4, 13, 5.4, -0.12, 0, Math.PI * 2); fillS(col);
      c.beginPath(); c.arc(2.5, hy - 14.6, 1.1, 0, Math.PI * 2); fillS(col);
    }
    if (acc === 'fedora') {
      const col = '#4a4038';
      c.beginPath(); c.ellipse(0.5, hy - 7.6, 16.5, 3.8, -0.05, 0, Math.PI * 2); fillS(shade(col, -0.08));
      c.beginPath(); c.moveTo(-8.6, hy - 8); c.bezierCurveTo(-9.4, hy - 19, 9.4, hy - 19, 8.6, hy - 8); c.closePath(); fillS(col);
      c.beginPath(); c.moveTo(-0.6, hy - 17.4); c.quadraticCurveTo(0.6, hy - 14.6, 1.6, hy - 17.4); c.strokeStyle = shade(col, -0.25); c.lineWidth = 0.8; c.stroke();
      c.fillStyle = '#1f1b18'; c.fillRect(-8.7, hy - 11, 17.4, 2.4);
    }
    if (acc === 'bandana') {
      const col = '#a83c32';
      c.beginPath(); c.ellipse(0, hy - 4.6, 12.6, 10, 0, Math.PI, Math.PI * 2); c.closePath(); fillS(col);
      c.fillStyle = 'rgba(255,255,255,.55)';
      for (const [x, y] of [[-7, -8], [-2, -11], [3, -9], [7.5, -6.5], [-4, -5.5], [1, -6]]) { c.beginPath(); c.arc(x, hy + y, 0.6, 0, Math.PI * 2); c.fill(); }
      const kx = front ? -12.2 : 0;
      c.beginPath(); c.moveTo(kx, hy - 3.6); c.lineTo(kx - 3.4, hy + 1.2); c.lineTo(kx - 0.4, hy + 0.6); c.closePath(); fillS(shade(col, -0.12));
      c.beginPath(); c.moveTo(kx, hy - 3.6); c.lineTo(kx + 1.8, hy + 2.6); c.lineTo(kx + 3.2, hy - 0.6); c.closePath(); fillS(shade(col, -0.12));
    }
    if (acc === 'headband') {
      c.strokeStyle = shade(accent, -0.3); c.lineWidth = 3.4;
      c.beginPath(); c.arc(0, hy - 0.4, 11.6, Math.PI * 1.08, Math.PI * 1.92); c.stroke();
      c.strokeStyle = accent; c.lineWidth = 2.4;
      c.beginPath(); c.arc(0, hy - 0.4, 11.6, Math.PI * 1.08, Math.PI * 1.92); c.stroke();
    }
    if (acc === 'hairclip') {
      c.save(); c.translate(front ? -6.2 : 5.4, hy - 9); c.rotate(front ? -0.5 : 0.5);
      rr(c, -2.4, -0.8, 4.8, 1.6, 0.8); fillS('#e8c35a'); c.restore();
    }
    if (acc === 'headphones') {
      c.strokeStyle = INK; c.lineWidth = 3.6;
      c.beginPath(); c.arc(0, hy, 13, Math.PI * 1.05, Math.PI * 1.95); c.stroke();
      c.strokeStyle = mochi ? '#ffb932' : '#2e3146'; c.lineWidth = 2.2;
      c.beginPath(); c.arc(0, hy, 13, Math.PI * 1.05, Math.PI * 1.95); c.stroke();
      c.beginPath(); c.ellipse(front ? -10.5 : 10.5, hy + 1, 3.4, 4.8, 0, 0, Math.PI * 2); fillS('#3a3f4e');
      if (mochi) {
        const x = front ? -11.2 : 11.2;
        c.beginPath(); c.ellipse(x, hy + 1, 3.1, 3.95, 0, 0, Math.PI * 2); fillS('#ffbd40');
        c.fillStyle = '#523039'; c.beginPath(); c.arc(x, hy + 1, 1.1, 0, Math.PI * 2); c.fill();
      }
    }
    if (acc === 'cap') {
      const cc = shade(shirt, -0.3);
      c.beginPath(); c.ellipse(0, hy - 6, 12.6, 8.2, 0, Math.PI, Math.PI * 2); c.closePath(); fillS(cc);
      c.beginPath(); c.arc(0, hy - 13.6, 1.5, 0, Math.PI * 2); fillS(shade(cc, 0.3));
      if (front) { c.beginPath(); c.ellipse(9.5, hy - 5, 7.5, 2.6, -0.12, 0, Math.PI * 2); fillS(shade(cc, -0.2)); }
    }
    if (acc === 'beanie') {
      const bc = shade(shirt, 0.15);
      c.beginPath(); c.ellipse(0, hy - 5, 12.4, 10.5, 0, Math.PI, Math.PI * 2); c.closePath(); fillS(bc);
      c.strokeStyle = rgba(shade(bc, -0.3), 0.5); c.lineWidth = 0.7; c.beginPath();
      for (let x = -9; x <= 9; x += 3) { c.moveTo(x, hy - 7); c.lineTo(x * 0.8, hy - 13); }
      c.stroke();
      rr(c, -12.6, hy - 7.5, 25.2, 4.2, 2); fillS(shade(bc, -0.15));
      c.beginPath(); c.arc(0, hy - 16, 3, 0, Math.PI * 2); fillS(shade(bc, 0.25));
    }
    void stroke;
  }

  /* ================= world building ================= */

  const ZONE_KINDS = { boss: 'ห้องหัวหน้า', meeting: 'ห้องประชุม', pantry: 'แพนทรี', lounge: 'เลานจ์', garden: 'สวนกลาง', cafe: 'คาเฟ่', game: 'ห้องสนุ๊ก', relax: 'ห้องพักผ่อน', temple: 'วิหารเทพ', news: 'ห้องข่าว' };

  /* ============ design C "วงแหวนอัฒจันทร์": a round office, every room a slice of a ring round a sunken sakura amphitheatre ============
     The tile grid stays (walking, items, the cache all work on it), but the walls are curved segments drawn like the old news
     room's round wall, floors are clipped to their slice, and the levels follow the radius (ringEl) instead of whole tiles. */
  /* "Skyline Atrium HQ" (17 พ.ย. 2026, Design): the grid layout on three
     terraces stepping down to the front: your room, the hub and meeting rooms on top, the departments in the middle, the cafe,
     lounge and the tree atrium on the ground; a wide stair at every door between terraces, a glass wall at the back as tall as
     the terraces, an artificial-turf wall with the office's name on the left. The round office below stays (ATRIUM_LAYOUT = false) */
  const ATRIUM_LAYOUT = true;
  const ATRIUM = { EL: [3.4, 1.7, 0], D3: 7, D2: 7, H: 36 };   // top / middle terrace heights, their depths, the depth of the whole floor
  const RING_LAYOUT = !ATRIUM_LAYOUT;
  const RING = { IN: 11, SB: 2, STEPS: [[6, -1.5], [7, -1], [8, -0.5]] };   // inner glass wall radius, stair depth, the amphitheatre rings
  const angDiff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
  const degOf = (dx, dy) => ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
  const rad = (d) => (d * Math.PI) / 180;
  function ringEl(R, x, y) {
    const dx = x - R.C, dy = y - R.C, r = Math.hypot(dx, dy);
    for (const [rr, e] of RING.STEPS) if (r < rr) return e;
    const z = R.secAt(dx, dy), L = (z && z.el) || 0;
    if (!L) return 0;
    if (r >= R.IN) return L;
    if (r > R.IN - R.SB && R.inGap(z, dx, dy)) return (L * (r - (R.IN - R.SB))) / R.SB;   // up the stair
    return 0;
  }
  // slices start at the back left: your room, the temple, the departments, cafe, games, meeting
  function layoutRing(zones) {
    const garden = zones.find((z) => z.kind === 'garden');
    const kinds = (k) => zones.filter((z) => z.kind === k);
    const order = [...kinds('boss'), ...kinds('temple'), ...kinds('dept'), ...kinds('cafe'), ...kinds('game'), ...kinds('meeting')];
    const n = order.length, step = 360 / n, half = step / 2, IN = RING.IN;
    order.forEach((z, i) => { z.ang = (180 + i * step) % 360; z.el = z.kind === 'boss' ? 1.6 : z.kind === 'temple' ? 1 : 0; });
    // the furniture box of a slice: the existing furnishing works on a rectangle, so find the one that sits inside the slice
    const fits = (z, C, RO, x0, y0) => {
      const ok = (px, py) => {
        const dx = px - C, dy = py - C, r = Math.hypot(dx, dy);
        if (r < IN + 0.85 || r > RO - 0.8) return false;
        return angDiff(degOf(dx, dy), z.ang) <= half - (Math.asin(Math.min(1, 0.85 / r)) * 180) / Math.PI;
      };
      for (let u = 0; u <= z.w; u += 0.5) if (!ok(x0 + u, y0) || !ok(x0 + u, y0 + z.d)) return false;
      for (let v = 0.5; v < z.d; v += 0.5) if (!ok(x0, y0 + v) || !ok(x0 + z.w, y0 + v)) return false;
      return true;
    };
    for (let RO = 20; RO <= 44; RO++) {
      const N = 2 * RO + 4, C = N / 2, rm = IN + (RO - IN) * 0.48;
      const placed = [];
      let good = true;
      for (const z of order) {
        const tx = C + rm * Math.cos(rad(z.ang)), ty = C + rm * Math.sin(rad(z.ang));
        let best = null;
        for (let y0 = 1; y0 + z.d < N; y0++) for (let x0 = 1; x0 + z.w < N; x0++) {
          const d = Math.hypot(x0 + z.w / 2 - tx, y0 + z.d / 2 - ty);
          if (best && d >= best.d) continue;
          if (fits(z, C, RO, x0, y0)) best = { x0, y0, d };
        }
        if (!best) { good = false; break; }
        placed.push([z, best]);
      }
      if (!good) continue;
      for (const [z, b] of placed) { z.x = b.x0; z.y = b.y0; }
      return ringTiles(order, garden, RO, N, C, step);
    }
    throw new Error('ring layout: the rooms do not fit');
  }
  function ringTiles(order, garden, RO, N, C, step) {
    const half = step / 2, IN = RING.IN, ang0 = order[0].ang - half;
    const R = { C, RO, IN, SB: RING.SB, N, W: N, H: N, order, step };
    R.secAt = (dx, dy) => order[Math.floor((((degOf(dx, dy) - ang0) % 360) + 360) % 360 / step) % order.length];
    R.inGap = (z, dx, dy) => { const c = Math.cos(rad(z.ang)), s = Math.sin(rad(z.ang)); return dx * c + dy * s > 0 && Math.abs(-dx * s + dy * c) < 1.55; };
    const floorOf = (z) => (z.kind === 'dept' ? 'carpet' : z.kind === 'cafe' ? 'checker' : z.kind === 'temple' ? 'temple' : 'wood');
    for (const z of order) {
      const c = Math.cos(rad(z.ang)), s = Math.sin(rad(z.ang));
      z.row = s < -0.05 ? 0 : 2;   // a slice in the north half has its outer glass along the top of its furniture box
      z.gap = { x: C + (IN - 0.15) * c, y: C + (IN - 0.15) * s };
      z.door = { x: Math.floor(z.gap.x) - 1, w: 3, y: Math.floor(z.gap.y) };
      z.floorType = floorOf(z);
    }
    garden.el = -1.5; garden.row = 1;
    const gr = RING.STEPS[2][0];
    garden.x = Math.floor(C - gr); garden.y = garden.x; garden.w = garden.d = Math.ceil(gr * 2);
    garden.door = { x: Math.floor(C) - 1, w: 3, y: Math.floor(C + gr) };
    const tiles = [], block = [];
    for (let y = 0; y < N; y++) {
      const row = [];
      for (let x = 0; x < N; x++) {
        const dx = x + 0.5 - C, dy = y + 0.5 - C, r = Math.hypot(dx, dy);
        let t;
        if (r > RO + 0.75) t = { zone: null, floor: 'turf', void: true };
        else if (r >= IN) { const z = R.secAt(dx, dy); t = { zone: z, floor: z.floorType }; }
        else if (r < gr) t = { zone: garden, floor: r < RING.STEPS[0][0] ? 'grass' : 'stone' };
        else t = { zone: null, floor: 'turf' };
        t.el = ringEl(R, x + 0.5, y + 0.5);
        let wall = !!t.void || r > RO - 0.7;
        if (!wall && Math.abs(r - IN) < 0.7) wall = !order.some((z) => R.inGap(z, dx, dy));
        if (!wall) for (let i = 0; i < order.length; i++) {
          const b = rad(ang0 + i * step), cb = Math.cos(b), sb = Math.sin(b);
          if (dx * cb + dy * sb > IN - 0.4 && Math.abs(-dx * sb + dy * cb) < 0.75) { wall = true; break; }
        }
        if (wall) block.push([x, y]);
        row.push(t);
      }
      tiles.push(row);
    }
    // the curved walls and the radial ones, as short straight segments (ringItems draws them), and a name plate over each door
    const walls = [], signs = [];
    const at = (r, a) => [C + r * Math.cos(rad(a)), C + r * Math.sin(rad(a))];
    const elAtAng = (a) => R.secAt(Math.cos(rad(a)), Math.sin(rad(a))).el || 0;
    for (let a = 0; a < 360; a += 5) {
      const m = rad(a + 2.5), far = Math.cos(m) + Math.sin(m) < 0;
      walls.push({ a: at(RO, a), b: at(RO, a + 5), H: far ? 2.6 : 0.75, kind: far ? 'tall' : 'rail', el: elAtAng(a + 2.5), post: true });
    }
    for (const z of order) {
      const a1 = z.ang - half, segs = Math.max(6, Math.round(step / 3));
      for (let i = 0; i < segs; i++) {
        const s1 = a1 + (step * i) / segs, s2 = a1 + (step * (i + 1)) / segs, m = at(IN, (s1 + s2) / 2);
        if (R.inGap(z, m[0] - C, m[1] - C)) continue;
        const nextIn = R.inGap(z, ...at(IN, s2 + step / segs / 2).map((v) => v - C));
        walls.push({ a: at(IN, s1), b: at(IN, s2), H: GLASS_H, kind: 'glass', el: z.el || 0, post: i === 0 || nextIn, postB: nextIn });
      }
      signs.push({ x: z.gap.x, y: z.gap.y, el: z.el || 0, text: z.name, color: z.color });
    }
    for (let i = 0; i < order.length; i++) {
      const b = ang0 + i * step, e = Math.max(order[i].el || 0, order[(i - 1 + order.length) % order.length].el || 0);
      for (let r = IN; r < RO - 0.01; r += 1) walls.push({ a: at(r, b), b: at(Math.min(RO, r + 1), b), H: GLASS_H, kind: 'glass', el: e, post: true });
    }
    Object.assign(R, { tiles, block, walls, signs, start: { x: Math.floor(C + 9.3 * Math.cos(rad(90))), y: Math.floor(C + 9.3 * Math.sin(rad(90))) } });
    return R;
  }
  // the amphitheatre (tree, koi pond, cushions on the steps), and what stands on the ring walk: the lift, the test tower, the news board
  function ringFurnish(R, zones, { add, spots, lights, trashes }) {
    const C = R.C, ci = Math.floor(C), out = {};
    out.gardenTree = add({ type: 'bigtree', x: ci - 1, y: ci - 1, w: 2, d: 2, block: true });
    lights.push({ x: C, y: C, z: 3.1, r: 3.4, kind: 'fairy' }, { x: C, y: C, z: 1.4, r: 3.6, kind: 'warm' });
    add({ type: 'pond', x: ci + 1, y: ci + 1, w: 3, d: 2, block: true });
    const cols = ['#ff9fbf', '#ffd27a', '#9fd3ff', '#c7a6ff'];
    RING.STEPS.slice(0, 2).forEach(([r0], k) => {
      const r = r0 + 0.5;
      for (let i = 0; i < 10; i++) {
        const a = rad(i * 36 + k * 18 + 9), cx = C + r * Math.cos(a), cy = C + r * Math.sin(a);
        const tx = -Math.cos(a), ty = -Math.sin(a), dir = Math.abs(tx) > Math.abs(ty) ? (tx > 0 ? 'E' : 'W') : ty > 0 ? 'S' : 'N';
        add({ type: 'cushion', x: Math.floor(cx), y: Math.floor(cy), w: 1, d: 1, cx, cy, color: cols[(i + k) % 4], flat: true });
        spots.push({ x: cx, y: cy, dir, sit: true, low: true, step: true });
      }
    });
    const bnd = (i) => R.order[i % R.order.length].ang - R.step / 2;
    const onWalk = (a, r = 10.1) => [Math.floor(C + r * Math.cos(rad(a))), Math.floor(C + r * Math.sin(rad(a)))];
    { const [x, y] = onWalk(bnd(0)); out.lift = add({ type: 'elevator', x, y, w: 1, d: 1, block: true }); lights.push({ x: x + 0.5, y: y + 0.5, z: 2.4, r: 1.6, kind: 'warm' }); }
    { const [x, y] = onWalk(bnd(1), 9.9); out.newsBoard = add({ type: 'newsboard', x: x - 1, y, w: 2, d: 1, block: true, face: 'S' }); lights.push({ x, y: y + 0.5, z: 1.4, r: 2.2, kind: 'tv' }); }
    { const [x, y] = onWalk(bnd(2)); out.ciTower = add({ type: 'citower', x, y, w: 1, d: 1, block: true }); lights.push({ x: x + 0.5, y: y + 0.5, z: 2.1, r: 2.6, kind: 'ci' }); }
    for (let i = 3; i < R.order.length; i++) {
      const [x, y] = onWalk(bnd(i));
      add({ type: i % 2 ? 'column' : 'statue', x, y, w: 1, d: 1, block: true, removable: true, v: 1, ivy: true });
      lights.push({ x: x + 0.5, y: y + 0.5, z: 1.6, r: 2.2, kind: 'warm' });
    }
    { const [x, y] = onWalk(bnd(3) + R.step / 2 - 6, 8.6); trashes.push(add({ type: 'trash', x, y, w: 1, d: 1, block: true, removable: true })); }
    return out;
  }
  function ringItems(world, key, statics, lift) {
    const R = world.ring;
    for (const s of R.walls) {
      const mx = (s.a[0] + s.b[0]) / 2, my = (s.a[1] + s.b[1]) / 2;
      statics.push(lift({ key: key(Math.floor(mx), Math.floor(my), 1.5), rect: bboxOf([P(s.a[0], s.a[1], 0), P(s.b[0], s.b[1], 0), P(s.a[0], s.a[1], s.H + 0.1), P(s.b[0], s.b[1], s.H + 0.1)], 10, 10), geo: { wall: [s.a[0], s.a[1], s.b[0], s.b[1], 0, s.H + 0.1] }, draw: (c) => drawRingSeg(c, s) }, s.el));
    }
    for (const g of R.signs) statics.push(lift({ key: key(Math.floor(g.x), Math.floor(g.y), 1.8), rect: bboxOf([P(g.x, g.y, GLASS_H + 0.1), P(g.x, g.y, GLASS_H + 0.75)], 70, 14), draw: (c) => drawTholosSign(c, g.x, g.y, GLASS_H, g.text) }, g.el));
  }
  function drawRingSeg(c, s) {
    const { a, b, H } = s, A = (z) => [a[0], a[1], z], B = (z) => [b[0], b[1], z];
    quad(c, A(0), B(0), B(H), A(H), s.kind === 'rail' ? 'rgba(196,228,246,.3)' : 'rgba(178,214,238,.2)', null);
    if (s.kind !== 'rail') { const m = (t, z) => P(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, z); poly(c, [m(0.15, 0.12), m(0.4, 0.12), m(0.85, H - 0.1), m(0.6, H - 0.1)], 'rgba(255,255,255,.16)', null); }
    quad(c, A(0), B(0), B(0.07), A(0.07), '#9aa3b2', null);
    quad(c, A(H - 0.06), B(H - 0.06), B(H), A(H), '#d5dbe4', 'rgba(70,80,100,.35)');
    const [h0x, h0y] = P(...A(H)), [h1x, h1y] = P(...B(H));
    c.strokeStyle = 'rgba(255,255,255,.75)'; c.lineWidth = 0.8; c.beginPath(); c.moveTo(h0x, h0y); c.lineTo(h1x, h1y); c.stroke();
    const post = (p) => { const [px, py] = P(p[0], p[1], 0), [, ty] = P(p[0], p[1], H); c.fillStyle = '#b9c1ce'; c.fillRect(px - 1.3, ty, 2.6, py - ty); c.fillStyle = 'rgba(255,255,255,.6)'; c.fillRect(px + 0.5, ty, 0.7, py - ty); };
    if (s.post) post(a);
    if (s.postB) post(b);
  }
  // the floor of the round office: the amphitheatre rings from the bottom up, then each slice clipped to its own shape
  function drawRingFloor(c, w, day) {
    const R = w.ring, C = R.C;
    const pt = (r, a, z) => P(C + r * Math.cos(rad(a)), C + r * Math.sin(rad(a)), z);
    const arc = (r, a1, a2, z, n) => { const out = []; n = n || Math.max(8, Math.ceil(Math.abs(a2 - a1) / 3)); for (let i = 0; i <= n; i++) out.push(pt(r, a1 + ((a2 - a1) * i) / n, z)); return out; };
    const HIDE = { el: 99 };
    const only = (pick, as) => ({ W: w.W, H: w.H, gardenTree: w.gardenTree, tiles: w.tiles.map((row, y) => row.map((t, x) => (pick(x + 0.5 - C, y + 0.5 - C) ? { ...t, ...as, el: 0 } : HIDE))) });
    const path = (pts) => { pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); };
    const clipTo = (pts, hole) => { c.beginPath(); path(pts); if (hole) path(hole); c.clip('evenodd'); };
    const face = (r, a1, a2, z0, z1, col, side) => {
      const n = Math.max(2, Math.ceil(Math.abs(a2 - a1) / 4));
      for (let i = 0; i < n; i++) {
        const s1 = a1 + ((a2 - a1) * i) / n, s2 = a1 + ((a2 - a1) * (i + 1)) / n, m = rad((s1 + s2) / 2), v = (Math.cos(m) + Math.sin(m)) * side;
        if (v <= 0.01) continue;
        poly(c, [pt(r, s1, z0), pt(r, s2, z0), pt(r, s2, z1), pt(r, s1, z1)], shade(col, -0.2 + v * 0.13), 'rgba(80,60,40,.22)', 0.6);
      }
    };
    poly(c, arc(R.RO + 0.4, 0, 360, 0, 144), '#eef0f3', 'rgba(80,90,110,.3)', 1);   // the ledge outside the glass
    const gz = w.zones.find((z) => z.kind === 'garden');
    const rings = [[0, RING.STEPS[0][0], -1.5, 'grass', gz], [RING.STEPS[0][0], RING.STEPS[1][0], -1, 'stone', gz], [RING.STEPS[1][0], RING.STEPS[2][0], -0.5, 'stone', gz], [RING.STEPS[2][0], R.IN + 0.75, 0, 'turf', null]];
    rings.forEach(([r1, r2, z, floor, zone], k) => {
      if (k) {
        const zl = rings[k - 1][2];
        poly(c, [...arc(r1, 0, 360, zl, 120), ...arc(r1 - 0.5, 360, 0, zl, 120)], 'rgba(20,14,8,.16)', null);   // contact shadow at the foot of the step
        face(r1, 0, 360, zl, z, '#e6dccb', -1);
      }
      c.save();
      clipTo(arc(r2, 0, 360, z, 144), r1 ? arc(r1, 0, 360, z, 144) : null);
      c.translate(0, -z * ZU);
      drawFloorLevel(c, only((dx, dy) => { const r = Math.hypot(dx, dy); return r > r1 - 1.3 && r < r2 + 1.3; }, { floor, zone }), 0);
      c.restore();
      if (k === 1 || k === 2) { c.strokeStyle = 'rgba(255,255,255,.55)'; c.lineWidth = 1; c.beginPath(); path(arc(r1, 0, 360, z, 120)); c.stroke(); }
    });
    // the slices, far ones first
    const depth = (z) => Math.cos(rad(z.ang)) + Math.sin(rad(z.ang));
    for (const z of [...R.order].sort((a, b) => depth(a) - depth(b))) {
      const L = z.el || 0, a1 = z.ang - R.step / 2, a2 = z.ang + R.step / 2;
      if (L > 0) {
        face(R.IN, a1, a2, 0, L, '#e3d6bf', -1);
        for (const [b, sgn] of [[a1, 1], [a2, -1]]) {
          const m = rad(b), v = sgn > 0 ? Math.sin(m) - Math.cos(m) : Math.cos(m) - Math.sin(m);
          if (v > 0) poly(c, [pt(R.IN, b, 0), pt(R.RO + 0.4, b, 0), pt(R.RO + 0.4, b, L), pt(R.IN, b, L)], shade('#d9ccb4', -0.12), 'rgba(80,60,40,.3)', 0.8);
        }
        face(R.RO + 0.4, a1, a2, 0, L, '#e8e2d6', 1);
      }
      c.save();
      clipTo([...arc(R.RO + 0.4, a1, a2, L), ...arc(R.IN, a2, a1, L)]);
      c.translate(0, -L * ZU);
      drawFloorLevel(c, only((dx, dy) => { const r = Math.hypot(dx, dy); return r > R.IN - 1.5 && r < R.RO + 1.6 && angDiff(degOf(dx, dy), z.ang) < R.step / 2 + 100 / r; }, { zone: z, floor: z.floorType }), 0);
      c.restore();
      // the room's colour along its edge; the snooker room dimmer
      poly(c, [...arc(R.RO - 0.3, a1 + 0.7, a2 - 0.7, L + 0.002), ...arc(R.IN + 0.3, a2 - 0.7, a1 + 0.7, L + 0.002)], z.kind === 'game' ? 'rgba(22,16,10,.2)' : null, rgba(z.kind === 'dept' ? z.color : shade(z.color, -0.1), 0.55), 2);
      if (L > 0) ringStair(c, R, z, L);
    }
    // light: the throne, the skylight on the tree, the sheen across the whole floor
    for (const z of w.zones) if (z.throne) { c.save(); c.translate(0, -(z.el || 0) * ZU); floorEllipse(c, z.throne.x, z.throne.y + 1.4, 2.8, `rgba(255,214,120,${0.2 - day.dark * 0.08})`, 0.002, 1); c.restore(); }
    if (w.gardenTree) { c.save(); c.translate(0, 1.5 * ZU); floorEllipse(c, C, C, 3.4, `rgba(255,246,205,${0.18 * (1 - day.dark * 0.6)})`, 0.002, 1); c.restore(); }
    c.save(); clipTo(arc(R.RO + 0.4, 0, 360, 0, 144));
    const g = c.createLinearGradient(...pt(R.RO, 225, 0), ...pt(R.RO, 45, 0));
    g.addColorStop(0, 'rgba(255,255,255,.1)'); g.addColorStop(0.5, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(30,20,40,.05)');
    c.fillStyle = g; c.fillRect(-1e4, -1e4, 2e4, 2e4);
    c.restore();
  }
  // a straight flight of marble steps from the ring walk up into a raised slice, brass rails either side
  function ringStair(c, R, z, L) {
    const n = 6, u = [Math.cos(rad(z.ang)), Math.sin(rad(z.ang))], v = [-u[1], u[0]], hw = 1.5, a0 = R.IN - R.SB;
    const Q = (al, lat, h) => P(R.C + u[0] * al + v[0] * lat, R.C + u[1] * al + v[1] * lat, h);
    const vis = (nx, ny) => nx + ny > 0;
    for (let k = 0; k < n; k++) {
      const s0 = a0 + (R.SB * k) / n, s1 = a0 + (R.SB * (k + 1)) / n, h0 = (L * k) / n, h = (L * (k + 1)) / n;
      for (const sg of [-1, 1]) if (vis(v[0] * sg, v[1] * sg)) poly(c, [Q(s0, hw * sg, 0), Q(s1, hw * sg, 0), Q(s1, hw * sg, h), Q(s0, hw * sg, h)], '#cdbfa6', 'rgba(80,60,40,.3)', 0.7);
      if (vis(-u[0], -u[1])) poly(c, [Q(s0, -hw, h0), Q(s0, hw, h0), Q(s0, hw, h), Q(s0, -hw, h)], '#d9ccb4', 'rgba(80,60,40,.3)', 0.7);
      poly(c, [Q(s0, -hw, h), Q(s0, hw, h), Q(s1, hw, h), Q(s1, -hw, h)], '#f3ece0', 'rgba(80,60,40,.2)', 0.7);
    }
    c.strokeStyle = GOLD; c.lineWidth = 1.6;
    for (const sg of [-1, 1]) {
      const p0 = Q(a0, hw * 0.95 * sg, 0.6), p1 = Q(R.IN, hw * 0.95 * sg, L + 0.6);
      c.beginPath(); c.moveTo(p0[0], p0[1]); c.lineTo(p1[0], p1[1]); c.stroke();
      const q0 = Q(a0, hw * 0.95 * sg, 0); c.beginPath(); c.moveTo(q0[0], q0[1]); c.lineTo(p0[0], p0[1]); c.stroke();
    }
  }
  // the round glass tower under the floor, the half turned to us
  function drawRingTower(c, w, day) {
    const R = w.ring, C = R.C, r = R.RO + 0.4, tint = tintFor(day), night = day.dark > 0.3, rnd = seeded('ringtower');
    const pt = (a, z) => P(C + r * Math.cos(rad(a)), C + r * Math.sin(rad(a)), z);
    const top = -SLAB, bot = -SLAB - TOWER_DEEP, S = 2.5;
    for (let a = -45; a < 135; a += S) {
      const m = rad(a + S / 2), k = (Math.cos(m) + Math.sin(m)) / Math.SQRT2, tone = -0.3 + k * 0.3;
      const p0 = pt(a, top), q0 = pt(a, bot);
      const g = c.createLinearGradient(p0[0], p0[1], q0[0], q0[1]);
      g.addColorStop(0, shade(tint('#cfe6f7', 0.88), tone)); g.addColorStop(0.45, shade(tint('#8fb7de', 0.88), tone)); g.addColorStop(1, shade(tint('#4c6f99', 0.88), tone));
      poly(c, [pt(a, top), pt(a + S, top), pt(a + S, bot), pt(a, bot)], g, null);
      if (night) for (let zz = top - 0.3; zz > bot + 0.5; zz -= 0.9) if (rnd() < 0.3) poly(c, [pt(a + 0.3, zz), pt(a + S - 0.3, zz), pt(a + S - 0.3, zz - 0.45), pt(a + 0.3, zz - 0.45)], 'rgba(255,196,120,.7)', null);
    }
    c.strokeStyle = 'rgba(235,242,250,.7)'; c.lineWidth = 1.4;
    for (let zz = top - 0.9; zz > bot; zz -= 0.9) { c.beginPath(); for (let a = -45; a <= 135; a += S) { const [x, y] = pt(a, zz); if (a === -45) c.moveTo(x, y); else c.lineTo(x, y); } c.stroke(); }
    c.strokeStyle = 'rgba(255,255,255,.35)'; c.lineWidth = 1;
    for (let a = -45; a <= 135; a += S * 2) { const [x0, y0] = pt(a, top), [x1, y1] = pt(a, bot); c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); }
    for (let a = -45; a < 135; a += S) poly(c, [pt(a, 0), pt(a + S, 0), pt(a + S, top), pt(a, top)], '#eef0f4', 'rgba(90,100,120,.22)', 0.5);
  }
  /* ---------- the atrium: an open floor. Top terrace along the back glass (your glass room, half the departments, the stair
     up, the temple), a middle terrace below it with an L-shaped wing along the turf wall (the other departments, the landing
     with the hub globe at the head of the grand stairs, the meeting room in the wing), and the ground (food hall, round
     lounge, the floating glass pod, trees in planters, games). No glass boxes round the departments: walls only for your room
     and the meeting room, railings wherever the floor drops. Coordinates in tiles; the levels are tile.el ---------- */
  function layoutAtrium(zones, edges) {
    const [E3, E2] = ATRIUM.EL, D3 = ATRIUM.D3, D2 = ATRIUM.D2, Y2 = D3 + D2, H = ATRIUM.H;
    const one = (k) => zones.find((z) => z.kind === k);
    const depts = zones.filter((z) => z.kind === 'dept');
    const boss = one('boss'), temple = one('temple'), meeting = one('meeting'), cafe = one('cafe'), lounge = one('lounge'), game = one('game'), garden = one('garden');
    const place = (z, x, y, w, d, row) => { if (z) Object.assign(z, { x, y, w, d, row }); };
    const topD = depts.slice(0, Math.ceil(depts.length / 2)), midD = depts.slice(topD.length);
    const midL = midD.slice(0, Math.ceil(midD.length / 2)), midR = midD.slice(midL.length);
    const DW = 12, SW = 6, WING = 13;
    // top terrace, left to right: your room, departments, the stair up from the middle terrace, the temple
    let x = 0;
    place(boss, x, 0, 10, D3, 0); x += 10;
    for (const z of topD) { place(z, x, 0, DW, D3, 0); x += DW; }
    const sx = x; x += SW;
    place(temple, x, 0, 14, D3, 0); x += temple ? 14 : 0;
    // middle terrace: departments on the left, the landing, (the stair), departments on the right
    let xl = 0;
    for (const z of midL) { place(z, xl, D3, DW, D2, 1); xl += DW; }
    let xr = sx + SW;
    for (const z of midR) { place(z, xr, D3, DW, D2, 1); xr += DW; }
    const W = Math.max(x, xr, xl + 20, 54);
    if (temple && temple.x + temple.w < W) temple.w = W - temple.x;
    // the grand stairs: in front of the landing between the left departments and the stair up
    const g0 = Math.max(xl + 2, WING + 3), g1 = Math.min(sx - 1, g0 + 16), gs = { x0: g0, x1: Math.max(g0 + 8, g1), y0: Y2, n: 5 };
    // the wing along the turf wall, with the meeting room in it; the ground
    place(meeting, 0, Y2 + 1, WING - 2, 8, 1);   // a two-tile way past it along the railing
    place(cafe, 0, Y2 + 14, 15, H - Y2 - 14, 2);
    place(lounge, 17, H - 9, 11, 9, 2);
    place(game, W - 13, Y2 + 2, 13, 10, 2);
    place(garden, WING + 1, Y2 + gs.n, W - WING - 15, H - Y2 - gs.n - 10, 2);
    // the work mezzanine: a raised deck (as high as the middle terrace) on the ground beside the lounge, hot desks on it,
    // a stair down on its right. The stair climbs to the left: a riser shows from the 2.5D camera only facing +x or +y
    const lz = lounge || { x: 17, w: 11 }, mx0 = lz.x + lz.w + 1;
    const MZ = { x0: mx0, x1: mx0 + 10, y0: H - 9, y1: H, sy0: H - 7, sy1: H - 4, n: 5 };
    const onMz = (x, y) => x >= MZ.x0 && x < MZ.x1 && y >= MZ.y0 && y < MZ.y1;
    const mzStair = (x, y) => x >= MZ.x1 && x < MZ.x1 + MZ.n && y >= MZ.sy0 && y < MZ.sy1;
    for (const z of zones) if (z.x != null) {
      const front = z.y + z.d;
      z.door = { x: z.x + Math.floor(z.w / 2) - 1, w: 3, y: z.row === 0 ? front : z.y };
      z.floorType = z.kind === 'dept' ? 'carpet' : z.kind === 'cafe' ? 'wood' : z.kind === 'temple' ? 'temple' : z.kind === 'garden' ? 'temple' : z.kind === 'game' ? 'carpet' : 'wood';
    }
    const inWing = (x, y) => x < WING && y < Y2 + 14;
    const stairUp = (x, y) => x >= sx && x < sx + SW && y >= D3 && y < D3 + 5;
    const grand = (x, y) => x >= gs.x0 && x < gs.x1 && y >= gs.y0 && y < gs.y0 + gs.n;
    const tiles = [];
    for (let y = 0; y < H; y++) {
      const row = [];
      for (let x = 0; x < W; x++) {
        const z = zones.find((q) => q.x != null && x >= q.x && x < q.x + q.w && y >= q.y && y < q.y + q.d && q.kind !== 'garden') || null;
        let el = y < D3 ? E3 : y < Y2 || inWing(x, y) ? E2 : 0, floor = z ? z.floorType : el > 0 ? 'wood' : 'temple';
        if (stairUp(x, y)) { el = Math.round((E3 - ((E3 - E2) * (y - D3 + 1)) / 6) * 100) / 100; floor = 'temple'; }
        if (grand(x, y)) { el = Math.round((E2 - (E2 * (y - gs.y0 + 1)) / (gs.n + 1)) * 100) / 100; floor = 'temple'; }
        if (onMz(x, y) && !z) { el = E2; floor = 'wood'; }
        if (mzStair(x, y) && !z) { el = Math.round(((E2 * (MZ.n - (x - MZ.x1))) / (MZ.n + 1)) * 100) / 100; floor = 'temple'; }
        const gz = !z && garden && x >= garden.x && x < garden.x + garden.w && y >= garden.y && y < garden.y + garden.d ? garden : null;
        row.push({ zone: z || gz, floor, el, stair: stairUp(x, y) || grand(x, y) || mzStair(x, y) });
      }
      tiles.push(row);
    }
    // railings wherever the floor drops; glass round your room and the meeting room, each with a doorway
    const elT = (x, y) => tiles[y][x].el;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (y > 0 && Math.abs(elT(x, y) - elT(x, y - 1)) > 0.45) edges.set(`${x},${y},N`, true);   // (a stair step is ~0.28)
      if (x > 0 && Math.abs(elT(x, y) - elT(x - 1, y)) > 0.45) edges.set(`${x},${y},W`, true);
    }
    const box = (z, doorSide) => {
      if (!z) return;
      const mid = (a, n) => a + Math.floor(n / 2);
      for (let xx = z.x; xx < z.x + z.w; xx++) {
        if (z.y > 0) edges.set(`${xx},${z.y},N`, true);
        if (z.y + z.d < H && !(doorSide === 'S' && Math.abs(xx - mid(z.x, z.w)) <= 1)) edges.set(`${xx},${z.y + z.d},N`, true);
      }
      for (let yy = z.y; yy < z.y + z.d; yy++) {
        if (z.x > 0) edges.set(`${z.x},${yy},W`, true);
        if (!(doorSide === 'E' && Math.abs(yy - mid(z.y, z.d)) <= 1)) edges.set(`${z.x + z.w},${yy},W`, true);
      }
      if (doorSide === 'E') z.door = { x: z.x + z.w - 1, w: 1, y: mid(z.y, z.d) };
    };
    box(boss, 'E');
    box(meeting, 'E');
    return { W, H, tiles, gs, sx, SW, D3, Y2, WING, MZ, start: { x: Math.floor(W / 2), y: H - 3 } };
  }
  // what stands in the open: the hub globe on the landing, seats on the grand stairs, trees in planters, the floating glass
  // pod over a ring of sofas, the round lounge, beanbags, the lift and the glass lift tubes by the stair up
  function atriumFurnish(A, zones, { add, spots, lights, trashes }) {
    const out = {}, [E3, E2] = ATRIUM.EL, gs = A.gs, gc = Math.floor((gs.x0 + gs.x1) / 2);
    const one = (k) => zones.find((z) => z.kind === k);
    out.codeTable = add({ type: 'hologlobe', x: gc - 1, y: A.D3 + 2, w: 3, d: 3, block: true, reach: 2.9 });
    out.codeTable.ax = out.codeTable.x + 1; out.codeTable.ay = out.codeTable.y + 1;
    lights.push({ x: gc + 0.5, y: A.D3 + 3.5, z: 1.8, r: 3.6, kind: 'holo' });
    out.newsBoard = add({ type: 'newsboard', x: gs.x0, y: A.D3 + 1, w: 2, d: 1, block: true, face: 'S' });
    lights.push({ x: gs.x0 + 1, y: A.D3 + 1.5, z: 1.4, r: 2.2, kind: 'tv' });
    out.ciTower = add({ type: 'citower', x: gs.x1 - 1, y: A.D3 + 1, w: 1, d: 1, block: true });
    lights.push({ x: gs.x1 - 0.5, y: A.D3 + 1.5, z: 2.1, r: 2.6, kind: 'ci' });
    for (let k = 0; k < gs.n; k++) for (let x = gs.x0 + 1; x < gs.x1 - 1; x += 2) if ((x + k) % 4 < 2) spots.push({ x: x + 0.5, y: gs.y0 + k + 0.62, dir: 'S', sit: true, step: true });
    // the lift to the other floors and two glass lift tubes, at the head of the stair up
    out.lift = add({ type: 'elevator', x: A.sx + 1, y: 0, w: 1, d: 1, block: true });
    lights.push({ x: A.sx + 1.5, y: 0.5, z: 2.4, r: 1.6, kind: 'warm' });
    for (const tx of [A.sx + 3, A.sx + 4]) add({ type: 'gtube', x: tx, y: 1, w: 1, d: 1, block: true });
    // trees in white planters
    const g = one('garden');
    const trees = [[gs.x0 - 2, A.Y2 + 2], [gs.x1 + 1, A.Y2 + 3], [A.W - 3, A.H - 3], [A.WING + 2, A.H - 12]];
    if (g) trees.push([g.x + Math.floor(g.w * 0.35), g.y + 2]);
    for (const [tx, ty] of trees) if (ty + 1 < A.H && tx + 1 < A.W) { add({ type: 'atree', x: tx, y: ty, w: 2, d: 2, block: true, removable: true }); lights.push({ x: tx + 1, y: ty + 1, z: 1.2, r: 2.4, kind: 'warm' }); }
    // the glass pod on its column, a ring of sofas under it
    if (g) {
      const px = g.x + Math.floor(g.w * 0.72), py = g.y + Math.floor(g.d / 2);
      out.pod = add({ type: 'pod', x: px - 1, y: py - 1, w: 3, d: 3, block: true });
      out.pod.ax = px; out.pod.ay = py;
      lights.push({ x: px + 0.5, y: py + 0.5, z: 3.4, r: 3.4, kind: 'warm' });
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2, cx = px + 0.5 + Math.cos(a) * 2.35, cy = py + 0.5 + Math.sin(a) * 2.35;
        add({ type: 'cushion', x: Math.floor(cx), y: Math.floor(cy), w: 1, d: 1, cx, cy, color: '#2ec4b6', flat: true });
        const tx = -Math.cos(a), ty = -Math.sin(a), dir = Math.abs(tx) > Math.abs(ty) ? (tx > 0 ? 'E' : 'W') : ty > 0 ? 'S' : 'N';
        if (i % 2 === 0) spots.push({ x: cx, y: cy, dir, sit: true, low: true });
      }
      out.halo = { x: g.x + g.w * 0.42, y: g.y + g.d * 0.5, r: 4.2 };
      lights.push({ x: out.halo.x, y: out.halo.y, z: WALL_H + E3 - 0.9, r: 4.6, kind: 'warm' });
    }
    // the work mezzanine: two rows of three hot desks (anyone can sit and work: you with your notebook, coworkers between
    // tasks), a whiteboard and a shelf, plants, floor lamps (no hanging ones: there is no ceiling over the deck to hang from)
    const M = A.MZ;
    if (M) {
      for (const dy of [M.y0 + 1, M.y0 + 4]) for (let k = 0; k < 3; k++) {
        const dx = M.x0 + 1 + k * 3;
        add({ type: 'desk', x: dx, y: dy, w: 2, d: 1, block: true, hot: true, deco: (dx + dy) % 3, mug: ['#ff7a6b', '#ffd166', '#6fd3b8', '#9b8cff', '#f4f1de', '#5aa8ff'][(dx + dy) % 6] });
        const chair = add({ type: 'chair', x: dx + 1, y: dy + 1, w: 1, d: 1, cx: dx + 1, cy: dy + 1.5, face: 'N' });
        spots.push({ x: dx + 1, y: dy + 1.5, dir: 'N', sit: true, chair, work: true });
        lights.push({ x: dx + 1, y: dy + 0.5, z: E2 + 1.2, r: 2.2, kind: 'warm' });
      }
      add({ type: 'whiteboard', x: M.x0, y: M.y1 - 2, w: 1, d: 1, block: true, removable: true });
      add({ type: 'shelf', x: M.x0 + 3, y: M.y1 - 1, w: 2, d: 1, block: true, removable: true });
      add({ type: 'plant', x: M.x0, y: M.y0, w: 1, d: 1, block: true, removable: true, v: 1 });
      add({ type: 'plant', x: M.x1 - 1, y: M.y1 - 1, w: 1, d: 1, block: true, removable: true, v: 2 });
      add({ type: 'lamp', x: M.x1 - 1, y: M.y0, w: 1, d: 1, block: true, removable: true });
      add({ type: 'lamp', x: M.x0, y: M.y0 + 3, w: 1, d: 1, block: true, removable: true });
    }
    // beanbags on a blue rug in the front corner
    add({ type: 'rug', x: A.W - 9, y: A.H - 7, w: 8, d: 5, flat: true });
    [['#ff6b5a', -8, -6, 'S'], ['#ffc845', -5, -4, 'W'], ['#a48bff', -7, -3, 'N'], ['#3d8bfd', -4, -6, 'S']].forEach(([col, dx, dy, dir]) => {
      add({ type: 'beanbag', x: A.W + dx, y: A.H + dy, w: 1, d: 1, color: col });
      spots.push({ x: A.W + dx + 0.5, y: A.H + dy + 0.5, dir, sit: true, low: true });
    });
    trashes.push(add({ type: 'trash', x: gs.x1 + 4, y: A.Y2 + 1, w: 1, d: 1, block: true, removable: true }));
    void E2;
    return out;
  }
  // the glass pod: a white column, a round floor, a table and chairs, a glass drum with mullions, a white roof ring
  function drawPod(c, o) {
    const cx = o.x + 1.5, cy = o.y + 1.5, R = 1.55, z0 = 2.2, h = 1.55;
    const ring = (r, z, n = 40, a0 = 0, a1 = Math.PI * 2) => { const a = []; for (let i = 0; i <= n; i++) { const t = a0 + ((a1 - a0) * i) / n; a.push(P(cx + r * Math.cos(t), cy + r * Math.sin(t), z)); } return a; };
    const front = (r, z0b, z1b) => [...ring(r, z0b, 24, -Math.PI / 4, (3 * Math.PI) / 4), ...ring(r, z1b, 24, -Math.PI / 4, (3 * Math.PI) / 4).reverse()];
    floorEllipse(c, cx, cy, 0.9, 'rgba(20,30,40,.18)', 0.003, 1);
    poly(c, front(0.28, 0, z0), '#e9ebef', 'rgba(80,90,110,.3)', 0.8);
    rec3(cx, cy, 0, 0.28, z0 - 0.18); rec3(cx, cy, z0 - 0.18, R + 0.1, 0.18); rec3(cx, cy, z0, R + 0.12, h);   // stem, deck, glass
    poly(c, front(R + 0.1, z0 - 0.18, z0), '#f4f5f7', 'rgba(80,90,110,.35)', 0.8);
    poly(c, ring(R + 0.1, z0), '#e8d5b7', 'rgba(80,90,110,.3)', 0.8);
    // inside: a round table and four chairs
    poly(c, front(0.5, z0, z0 + 0.7), '#f4f2ee', null);
    poly(c, ring(0.5, z0 + 0.7), '#ffffff', 'rgba(80,90,110,.3)', 0.6);
    for (const [a, col] of [[0.3, '#ff6b5a'], [1.9, '#3d8bfd'], [3.5, '#ffc845'], [5.0, '#2ec4b6']]) {
      const [x, y] = P(cx + Math.cos(a) * 0.95, cy + Math.sin(a) * 0.95, z0 + 0.45);
      c.fillStyle = col; c.beginPath(); c.ellipse(x, y, 6, 3.5, 0, 0, Math.PI * 2); c.fill();
    }
    poly(c, front(R, z0, z0 + h), 'rgba(185,222,250,.28)', 'rgba(255,255,255,.75)', 1);
    c.strokeStyle = 'rgba(255,255,255,.8)'; c.lineWidth = 1;
    for (let a = -Math.PI / 4; a <= (3 * Math.PI) / 4 + 0.01; a += Math.PI / 6) { const [x0, y0] = P(cx + R * Math.cos(a), cy + R * Math.sin(a), z0), [x1, y1] = P(cx + R * Math.cos(a), cy + R * Math.sin(a), z0 + h); c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); }
    poly(c, [...ring(R + 0.12, z0 + h), ...ring(R - 0.25, z0 + h).reverse()], '#ffffff', 'rgba(80,90,110,.35)', 0.8);
  }
  // a big tree in a round white planter
  function drawAtriumTree(c, o, dark) {
    if (LOOK) return drawLookTree(c, o, dark);
    const cx = o.x + 1, cy = o.y + 1;
    const ring = (r, z) => { const a = []; for (let i = 0; i <= 32; i++) { const t = (i / 32) * Math.PI * 2; a.push(P(cx + r * Math.cos(t), cy + r * Math.sin(t), z)); } return a; };
    const half = (r, z) => { const a = []; for (let i = 0; i <= 16; i++) { const t = -Math.PI / 4 + (i / 16) * Math.PI; a.push(P(cx + r * Math.cos(t), cy + r * Math.sin(t), z)); } return a; };
    floorEllipse(c, cx + 0.1, cy + 0.1, 1, 'rgba(20,30,20,.2)', 0.003, 1);
    poly(c, [...half(0.85, 0), ...half(0.85, 0.55).reverse()], '#eceef1', 'rgba(80,90,110,.3)', 0.8);
    rec3(cx, cy, 0, 0.85, 0.55);
    poly(c, ring(0.85, 0.55), '#f7f8fa', 'rgba(80,90,110,.3)', 0.8);
    poly(c, ring(0.72, 0.56), '#6b5a48', null);
    const [bx, by] = P(cx, cy, 0.55), [tx, ty] = P(cx, cy, 3.3);
    c.strokeStyle = '#6e5038'; c.lineWidth = 7; c.lineCap = 'round';
    c.beginPath(); c.moveTo(bx, by); c.lineTo(tx, ty); c.stroke();
    c.lineWidth = 3.5; c.beginPath(); c.moveTo(tx, ty + 30); c.lineTo(tx - 24, ty + 4); c.moveTo(tx, ty + 20); c.lineTo(tx + 22, ty - 2); c.stroke();
    const rnd = seeded(hash(`atree${o.x},${o.y}`));
    const cols = dark > 0.3 ? ['#2f4a36', '#37563f', '#29412f', '#41634a'] : ['#3f8a4a', '#4f9e55', '#2f6b3a', '#5aae5e', '#6fbf68'];
    for (let k = 0; k < 30; k++) {
      const a = rnd() * Math.PI * 2, r = rnd() * 40;
      c.fillStyle = cols[k % cols.length];
      c.beginPath(); c.ellipse(tx + Math.cos(a) * r, ty - 18 + Math.sin(a) * r * 0.6 - (k > 22 ? 16 : 0), 20 + rnd() * 9, 15 + rnd() * 6, 0, 0, Math.PI * 2); c.fill();
    }
  }
  // a cylindrical glass lift shaft from the middle terrace up past the top one, the car waiting half way
  function drawGlassTube(c, o) {
    const cx = o.x + 0.5, cy = o.y + 0.5, r = 0.45, top = 2.9;
    const half = (z) => { const a = []; for (let i = 0; i <= 14; i++) { const t = -Math.PI / 4 + (i / 14) * Math.PI; a.push(P(cx + r * Math.cos(t), cy + r * Math.sin(t), z)); } return a; };
    const ring = (z) => { const a = []; for (let i = 0; i <= 24; i++) { const t = (i / 24) * Math.PI * 2; a.push(P(cx + r * Math.cos(t), cy + r * Math.sin(t), z)); } return a; };
    poly(c, [...half(0.9), ...half(1.9).reverse()], 'rgba(255,200,69,.75)', 'rgba(150,110,30,.5)', 0.8);
    poly(c, ring(1.9), '#ffe6a3', null);
    poly(c, [...half(0), ...half(top).reverse()], 'rgba(200,230,255,.25)', 'rgba(255,255,255,.85)', 1);
    rec3(cx, cy, 0, r, top);
    poly(c, ring(top), 'rgba(255,255,255,.9)', 'rgba(80,90,110,.3)', 0.6);
  }
  let world_doorFrames = [];
  function buildWorld(rooms, agents) {
    const zones = rooms.map((r, i) => ({ ...r, kind: 'dept', idx: i, members: agents.filter((a) => a.room === r.id) }));
    const strays = agents.filter((a) => !rooms.some((r) => r.id === a.room));
    if (strays.length && zones[0]) zones[0].members.push(...strays);
    zones.push({ id: '__garden', name: ZONE_KINDS.garden, kind: 'garden', color: '#6aa85c', members: [] });
    zones.push({ id: '__meeting', name: ZONE_KINDS.meeting, kind: 'meeting', color: '#c9965f', members: [] });
    zones.push({ id: '__pantry', name: ZONE_KINDS.pantry, kind: 'pantry', color: '#3fb6a8', members: [] });
    zones.push({ id: '__lounge', name: ZONE_KINDS.lounge, kind: 'lounge', color: '#b17ad6', members: [] });
    zones.push({ id: '__cafe', name: ZONE_KINDS.cafe, kind: 'cafe', color: '#c8814f', members: [] });
    zones.push({ id: '__game', name: ZONE_KINDS.game, kind: 'game', color: '#2f9e6b', members: [] });
    zones.push({ id: '__relax', name: ZONE_KINDS.relax, kind: 'relax', color: '#8a7fd6', members: [] });
    zones.push({ id: '__temple', name: ZONE_KINDS.temple, kind: 'temple', color: '#e8b84a', members: [] });
    zones.push({ id: '__news', name: ZONE_KINDS.news, kind: 'news', color: '#d6b25e', members: [] });
    zones.push({ id: '__boss', name: ZONE_KINDS.boss, kind: 'boss', color: '#e0a83a', members: [] });
    // design C: the lounge is the amphitheatre, the pantry joins the cafe; the rest room and the news room are not slices
    if (RING_LAYOUT) for (const k of ['pantry', 'lounge', 'relax', 'news']) { const i = zones.findIndex((z) => z.kind === k); if (i >= 0) zones.splice(i, 1); }
    if (ATRIUM_LAYOUT) for (const k of ['pantry', 'relax', 'news']) { const i = zones.findIndex((z) => z.kind === k); if (i >= 0) zones.splice(i, 1); }   // their drinks and board move into the open
    for (const z of zones) {
      if (z.kind === 'dept') {
        const n = Math.max(1, z.members.length);
        z.w = Math.max(8, Math.min(3, n) * 3 + 2);
        z.d = Math.max(6, Math.ceil(n / 3) * 3 + 2);
      } else if (z.kind === 'meeting') { z.w = 10; z.d = 7; }
      else if (z.kind === 'boss') { z.w = 8; z.d = 6; }
      else if (z.kind === 'garden') { z.w = 12; z.d = 7; }   // the sunken atrium in the middle of everything
      else if (z.kind === 'pantry' || z.kind === 'cafe' || z.kind === 'relax') { z.w = 8; z.d = 6; }
      else if (z.kind === 'game') { z.w = 9; z.d = 6; }
      else if (z.kind === 'temple') { z.w = 10; z.d = 7; }
      else if (z.kind === 'news') { z.w = 9; z.d = 7; }
      else { z.w = 10; z.d = 6; }
      if (RING_LAYOUT && z.kind === 'boss') { z.w = 11; z.d = 6; }   // room for the code globe
      if (RING_LAYOUT && z.kind === 'cafe') z.w = 9;                   // the pantry's drinks too
      if (RING_LAYOUT && z.kind === 'temple') z.w = 9;                 // the diagonal slices are the tight ones
      if (RING_LAYOUT && z.kind === 'meeting') z.d = 6;
    }
    let W, H, d0 = 0, rows = [], ring = null, atrium = null;
    const CORR = 3, corridors = [], edges = new Map(), tiles = [];
    world_doorFrames = [];
    if (RING_LAYOUT) {
      ring = layoutRing(zones);
      W = ring.W; H = ring.H;
      for (const row of ring.tiles) tiles.push(row);
      rows = [0, 1, 2];
    } else if (ATRIUM_LAYOUT) {
      atrium = layoutAtrium(zones, edges);
      W = atrium.W; H = atrium.H;
      for (const row of atrium.tiles) tiles.push(row);
      rows = [0, 1, 2];
    } else {
    const nRows = zones.length <= 4 ? 2 : 3;
    const per = Math.ceil(zones.length / nRows);
    rows = [];
    for (let i = 0; i < zones.length; i += per) rows.push(zones.slice(i, i + per));
    {
      const mid = rows[Math.floor((rows.length - 1) / 2)];
      const ri = rows.findIndex((r) => r.some((z) => z.kind === 'garden'));
      const gi = rows[ri].findIndex((z) => z.kind === 'garden');
      const mi = Math.floor((mid.length - 1) / 2);
      [rows[ri][gi], mid[mi]] = [mid[mi], rows[ri][gi]];
    }
    {
      // the temple sits on the back row so the god faces the camera, with the windows and the sky behind him
      const ri = rows.findIndex((r) => r.some((z) => z.kind === 'temple'));
      if (ri > 0) {
        const ti = rows[ri].findIndex((z) => z.kind === 'temple');
        const back = rows[0];
        const bi = back.map((z, i) => (z.kind === 'garden' ? -1 : i)).filter((i) => i >= 0).pop();
        [rows[ri][ti], back[bi]] = [back[bi], rows[ri][ti]];
      }
    }
    {
      // the round news room goes on the back row too: its door (and the board facing it) is then always on the corridor side
      const ri = rows.findIndex((r) => r.some((z) => z.kind === 'news'));
      if (ri > 0) {
        const ni = rows[ri].findIndex((z) => z.kind === 'news');
        const bi = rows[0].findIndex((z) => z.kind !== 'garden' && z.kind !== 'temple');
        if (bi >= 0) [rows[ri][ni], rows[0][bi]] = [rows[0][bi], rows[ri][ni]];
      }
    }
    const rowW = (row) => row.reduce((s, z) => s + z.w, 0);
    W = Math.max(...rows.map(rowW));
    rows.forEach((row) => {
      let spare = W - rowW(row);
      for (let i = 0; spare > 0; i = (i + 1) % row.length, spare--) row[i].w += 1;
    });
    let yy = 0;
    rows.forEach((row, ri) => {
      const d = Math.max(...row.map((z) => z.d));
      let x = 0;
      for (const z of row) { z.d = d; z.row = ri; z.x = x; z.y = yy; x += z.w; }
      yy += d;
      if (ri < rows.length - 1) { corridors.push(yy); yy += CORR; }
    });
    H = yy;
    d0 = corridors[0];
    for (let y = 0; y < H; y++) { tiles.push([]); for (let x = 0; x < W; x++) tiles[y].push({ zone: null, floor: 'turf' }); }
    for (const z of zones) for (let y = z.y; y < z.y + z.d; y++) for (let x = z.x; x < z.x + z.w; x++) {
      tiles[y][x] = { zone: z, floor: z.kind === 'dept' ? 'carpet' : z.kind === 'pantry' ? 'tile' : z.kind === 'cafe' ? 'checker' : z.kind === 'garden' ? 'grass' : z.kind === 'temple' ? 'temple' : z.kind === 'news' ? 'turf' : 'wood' };
    }

    // glass partitions (edges): N = line y between x..x+1, W = line x between y..y+1
    const door = new Set();
    const addEdge = (k) => { if (!edges.has(k)) edges.set(k, true); };
    for (const z of zones) {
      const doorW = z.w >= 9 ? 3 : 2;
      if (z.kind === 'garden' || z.kind === 'news') { z.door = { x: z.x + Math.floor((z.w - doorW) / 2), w: doorW, y: z.row === 0 ? z.y + z.d : z.y }; continue; }   // the news room's wall is its own circle
      const doorX = z.x + Math.floor((z.w - doorW) / 2);
      z.door = { x: doorX, w: doorW, y: z.row === 0 ? z.y + z.d : z.y };
      for (let x = z.x; x < z.x + z.w; x++) {
        const isDoor = x >= doorX && x < doorX + doorW;
        const lastRow = z.row === rows.length - 1;
        if (z.y > 0) { if (z.row > 0 && isDoor) door.add(`${x},${z.y},N`); else addEdge(`${x},${z.y},N`); }
        if (z.y + z.d < H) { if (!lastRow && isDoor) door.add(`${x},${z.y + z.d},N`); else addEdge(`${x},${z.y + z.d},N`); }
      }
      for (let y = z.y; y < z.y + z.d; y++) {
        if (z.x > 0) addEdge(`${z.x},${y},W`);
        if (z.x + z.w < W) addEdge(`${z.x + z.w},${y},W`);
      }
    }
    for (const k of door) edges.delete(k);
    // levels (design B "ลานซากุระหลายระดับ"): the sakura garden sinks into an atrium with wide steps down from both
    // walkways, the boss's room is a raised mezzanine, the lounge a sunken conversation pit, the temple stands on a plinth.
    // A room's door row steps half way; walking ignores the levels (the steps are everywhere one tile apart)
    const LEVEL = { garden: -1.8, lounge: -0.9, temple: 1.1 };   // not the boss's room: on the front row its door and stair face away, it looked like a floating slab
    for (const z of zones) {
      const L = LEVEL[z.kind];
      if (!L) continue;
      z.el = L;
      const inRow = z.door && (z.door.y === z.y ? z.y : z.y + z.d - 1);
      for (let y = z.y; y < z.y + z.d; y++) for (let x = z.x; x < z.x + z.w; x++) {
        let e = L;
        if (z.kind === 'garden') { const k = Math.min(y - z.y, z.y + z.d - 1 - y); if (k < 2) { e = Math.round(L * ((k + 1) / 3) * 100) / 100; tiles[y][x].floor = 'temple'; } }
        else if (y === inRow && x >= z.door.x && x < z.door.x + z.door.w) { e = Math.min(0, L); tiles[y][x].ramp = { a: 0, b: L, dir: inRow === z.y ? 1 : -1 }; }   // the stairwell floor is the lower level
        tiles[y][x].el = e;
      }
      if (z.kind !== 'garden' && z.door) z.stair = { x: z.door.x, y: inRow, w: z.door.w, L, dir: inRow === z.y ? 1 : -1 };
    }
    world_doorFrames = [];
    for (const z of zones) {
      if (z.kind === 'garden' || z.kind === 'news') continue;
      const lineMain = z.door.y;
      world_doorFrames.push({ x: z.door.x, w: z.door.w, line: lineMain, text: z.name, color: z.color });
      if (z.row > 0 && z.row < rows.length - 1) world_doorFrames.push({ x: z.door.x, w: z.door.w, line: z.y + z.d, text: null });
    }
    }

    const objects = [];
    let newsBoard = null;
    const newsRing = [];   // tiles under the news room's round wall: nobody walks there (the door gap excepted)
    let aiBoard = null, lightPanel = null, bossDesk = null, costBoard = null, ciTower = null, bossSeat = null, wallCal = null, guideShelf = null, gardenTree = null, codeTable = null, templeAltar = null;
    // the code globe stands in your room; only if it is too small, a smaller one goes to a planning room (rows 4-5 free: one row of desks)
    const bossRoomy = !ATRIUM_LAYOUT && zones.some((z) => z.kind === 'boss' && z.w >= 11 && z.d >= 5);
    const roomy = (z) => !ATRIUM_LAYOUT && !bossRoomy && z.kind === 'dept' && z.members.length <= 3 && z.d >= 7 && z.w >= 7;
    const mapZone = zones.find((z) => roomy(z) && /plan|วางแผน/i.test(`${z.id} ${z.name}`))
      || zones.find((z) => roomy(z) && z.members.some((a) => a.canDelegate)) || zones.find(roomy);
    const drinks = [], trashes = [];
    const seats = {};
    const spots = [];
    const meetingSeats = [];
    const lights = [];
    const add = (o) => { o.ax = o.x + (o.w || 1) - 1; o.ay = o.y + (o.d || 1) - 1; objects.push(o); return o; };

    for (const z of zones) {
      const cx = z.x + z.w / 2, cy = z.y + z.d / 2;
      lights.push({ x: cx - z.w / 4, y: cy, z: 0, r: 4.2, kind: 'ceiling' }, { x: cx + z.w / 4, y: cy, z: 0, r: 4.2, kind: 'ceiling' });
      const back = z.row === 0;                                  // back side = outer window wall
      const by = back ? z.y : z.y + z.d - 1;                     // furniture row along the far side

      if (z.kind === 'dept') {
        z.members.forEach((a, k) => {
          const dx = z.x + 1 + (k % 3) * 3;
          const dy = z.y + 1 + Math.floor(k / 3) * 3;
          const h = hash(a.id);
          add({ type: 'desk', x: dx, y: dy, w: 2, d: 1, block: true, owner: a.id, mug: ['#ff7a6b', '#ffd166', '#6fd3b8', '#9b8cff', '#f4f1de', '#5aa8ff'][h % 6], deco: h % 3 });
          const chair = add({ type: 'chair', x: dx + 1, y: dy + 1, w: 1, d: 1, cx: dx + 1, cy: dy + 1.5, face: 'N', owner: a.id });
          seats[a.id] = { x: dx + 1, y: dy + 1.5, tx: dx + 1, ty: dy + 1, dir: 'N', chair, zone: z.id };
          lights.push({ x: dx + 1, y: dy + 0.4, z: 1, r: 1.6, kind: 'monitor', owner: a.id });
        });
        const isOps = /ops|infra|server|devops|cloud/i.test(`${z.name} ${z.id}`);
        if (back) {
          add({ type: isOps ? 'rack' : 'shelf', x: z.x + z.w - 2, y: z.y, w: isOps ? 1 : 2, d: 1, block: true, removable: true });
          if (isOps) add({ type: 'rack', x: z.x + z.w - 1, y: z.y, w: 1, d: 1, block: true, removable: true });
          add({ type: z.idx === 0 ? 'kanban' : 'whiteboard', x: z.x, y: z.y, w: 1, d: 1, block: true, removable: true });
        } else {
          add({ type: isOps ? 'rack' : 'cabinet', x: z.x + z.w - 1, y: z.y + z.d - 1, w: 1, d: 1, block: true, removable: true });
          add({ type: 'whiteboard', x: z.x, y: z.y + z.d - 1, w: 1, d: 1, block: true, removable: true });
        }
        add({ type: 'plant', x: z === mapZone ? z.x : z.x + z.w - 1, y: back ? z.y + z.d - 1 : z.y, w: 1, d: 1, block: true, removable: true, v: z.idx % 3 });   // the code globe takes the other corner
        if (z === mapZone) {
          // against the side wall, clear of the centred door and its sign
          codeTable = add({ type: 'hologlobe', x: z.x + z.w - 3, y: z.y + 4, w: 2, d: 2, block: true });
          codeTable.ax = codeTable.x; codeTable.ay = codeTable.y + 1;
          lights.push({ x: codeTable.x + 1, y: codeTable.y + 1, z: 1.4, r: 2.6, kind: 'holo' });
        }
        if (isOps) lights.push({ x: z.x + z.w - 1, y: z.y + 0.5, z: 1, r: 2, kind: 'rack' });
      } else if (z.kind === 'garden') {
        if (ring || atrium) continue;   // the amphitheatre / the atrium are furnished by ringFurnish / atriumFurnish
        const tx = z.x + Math.floor(z.w / 2) - 1, ty = z.y + Math.floor(z.d / 2) - 1;
        gardenTree = add({ type: 'bigtree', x: tx, y: ty, w: 2, d: 2, block: true });
        lights.push({ x: tx + 1, y: ty + 1, z: 3.1, r: 3.4, kind: 'fairy' });
        if (z.w >= 12) add({ type: 'pond', x: tx - 4, y: ty, w: 3, d: 2, block: true });
        // sitting on the edge of the middle step, feet down in the atrium, facing the tree
        for (const u of [1.5, 3.5, 6.5, 8.5]) spots.push({ x: z.x + u, y: z.y + z.d - 2 - 0.05, dir: 'N', sit: true, step: true });
        for (const u of [4.5, 8.5]) spots.push({ x: z.x + u, y: z.y + 2 + 0.05, dir: 'S', sit: true, step: true });
        if (z.w < 12) { add({ type: 'bench', x: tx - 3, y: ty, w: 1, d: 2, block: true, face: 'E' }); spots.push({ x: tx - 2.55, y: ty + 0.5, dir: 'E', sit: true, bench: true }, { x: tx - 2.55, y: ty + 1.5, dir: 'E', sit: true, bench: true }); }
        for (const [px, py] of [[z.x, z.y], [z.x + z.w - 1, z.y], [z.x + z.w - 1, z.y + z.d - 1], [z.x, z.y + z.d - 1]]) add({ type: 'column', x: px, y: py, w: 1, d: 1, block: true, removable: true, ivy: true });
        lights.push({ x: tx + 1, y: ty + 1, z: 1.4, r: 3.4, kind: 'warm' });
        trashes.push(add({ type: 'trash', x: z.x + z.w - 1, y: z.y + Math.floor(z.d / 2), w: 1, d: 1, block: true, removable: true }));
      } else if (z.kind === 'boss') {
        // your own desk: the in-tray stacks up with work waiting for review, the board shows today's cost
        // everything stands along the far wall so nothing hides the desk; keep clear of a door on that side
        const dy = z.y + 2;
        bossDesk = add({ type: 'bossdesk', x: z.x + 2, y: dy, w: 2, d: 1, block: true });
        const bossChair = add({ type: 'chair', x: z.x + 3, y: dy + 1, w: 1, d: 1, cx: z.x + 3.5, cy: dy + 1.5, face: 'N' });
        bossSeat = { x: z.x + 3.5, y: dy + 1.5, dir: 'N', chair: bossChair };
        costBoard = add({ type: 'costboard', x: z.x + z.w - 2, y: z.y, w: 2, d: 1, block: true });
        // the rules of AI use and what each part costs (app.js openAiRules): on the far wall, between the calendar and the cost board
        if (z.w >= 8) aiBoard = add({ type: 'aiboard', x: z.x + 3, y: z.y, w: 2, d: 1, block: true });
        add({ type: 'statue', x: z.x + z.w - 1, y: z.y + z.d - 1, w: 1, d: 1, block: true, removable: true, v: 0 });
        guideShelf = add({ type: 'cabinet', x: z.x, y: z.y, w: 1, d: 1, block: true });
        wallCal = add({ type: 'wallcal', x: z.x + 1, y: z.y, w: 1, d: 1, block: true });
        lightPanel = add({ type: 'lightpanel', x: z.x, y: z.y + 2, w: 1, d: 1, block: true });   // a row down from the calendar, so E picks the switch
        trashes.push(add({ type: 'trash', x: z.x + z.w - 1, y: z.y + 2, w: 1, d: 1, block: true, removable: true }));
        lights.push({ x: z.x + 3, y: dy + 0.4, z: 1, r: 1.8, kind: 'warm' });
        if (bossRoomy) {
          // the code globe: right of the door, clear of the desk, the trash bin and the statue in the corner
          codeTable = add({ type: 'hologlobe', x: z.x + z.w - 5, y: z.y + Math.max(1, z.d - 4), w: 3, d: 3, block: true, reach: 2.9 });
          codeTable.ax = codeTable.x + 1; codeTable.ay = codeTable.y + 1;   // one item drawn in order of its centre (sliced, the columns repainted each other: up to 9 globes a frame)
          lights.push({ x: codeTable.x + 1.5, y: codeTable.y + 1.5, z: 1.8, r: 3.6, kind: 'holo' });
        }
      } else if (z.kind === 'meeting') {
        add({ type: 'mtable', x: z.x + 2, y: z.y + 2, w: 6, d: 2, block: true });
        for (let i = 0; i < 6; i++) {
          const top = add({ type: 'chair', x: z.x + 2 + i, y: z.y + 1, w: 1, d: 1, cx: z.x + 2.5 + i, cy: z.y + 1.5, face: 'S' });
          const bot = add({ type: 'chair', x: z.x + 2 + i, y: z.y + 4, w: 1, d: 1, cx: z.x + 2.5 + i, cy: z.y + 4.5, face: 'N' });
          meetingSeats.push({ x: z.x + 2.5 + i, y: z.y + 1.5, tx: z.x + 2 + i, ty: z.y + 1, dir: 'S', chair: top });
          meetingSeats.push({ x: z.x + 2.5 + i, y: z.y + 4.5, tx: z.x + 2 + i, ty: z.y + 4, dir: 'N', chair: bot });
        }
        add({ type: 'screen', x: z.x + 8, y: back ? z.y : z.y + 5, w: 2, d: 1, block: true });
        add({ type: 'amphora', x: z.x, y: z.y, w: 1, d: 1, block: true, removable: true, v: 0 });
        add({ type: 'amphora', x: z.x + z.w - 1, y: z.y + z.d - 1, w: 1, d: 1, block: true, removable: true, v: 1 });
        lights.push({ x: z.x + 9, y: z.y + 0.6, z: 1, r: 2.2, kind: 'tv' });
        z.meetingRoom = true;
      } else if (z.kind === 'cafe') {
        // espresso bar along the far side, bistro tables in the middle, the door side kept clear
        const row = (k) => (back ? z.y + k : z.y + z.d - 1 - k);
        drinks.push({ kind: 'coffee', o: add({ type: 'cafebar', x: z.x, y: row(0), w: 3, d: 1, block: true }) });
        add({ type: 'menuboard', x: z.x + 3, y: row(0), w: 1, d: 1, block: true, removable: true });
        add({ type: 'plant', x: z.x + 4, y: row(0), w: 1, d: 1, block: true, removable: true, v: 0 });
        trashes.push(add({ type: 'trash', x: z.x + z.w - 1, y: row(0), w: 1, d: 1, block: true, removable: true }));
        for (const [tx, ty] of [[z.x + 1, row(2)], [z.x + z.w - 3, row(2)], [z.x + 1, row(4)], [z.x + z.w - 3, row(4)]]) {
          add({ type: 'bistro', x: tx, y: ty, w: 1, d: 1, block: true, removable: true });
          for (const [sx, dir] of [[tx - 0.5, 'E'], [tx + 1.5, 'W']]) {
            add({ type: 'cafestool', x: Math.floor(sx), y: ty, w: 1, d: 1, cx: sx, cy: ty + 0.5 });
            spots.push({ x: sx, y: ty + 0.5, dir, sit: true, cafe: true });
          }
          lights.push({ x: tx + 0.5, y: ty + 0.5, z: 1.2, r: 1.8, kind: 'warm' });
        }
        spots.push({ x: z.x + 1.5, y: row(1) + 0.5, dir: back ? 'N' : 'S' });
        lights.push({ x: z.x + 1.5, y: row(0) + 0.5, z: 1, r: 2.2, kind: 'warm' });
        if (ring || atrium) {   // the pantry's drinks live here in the round office and the atrium
          drinks.push({ kind: 'soda', o: add({ type: 'vending', x: z.x + 5, y: row(0), w: 1, d: 1, block: true }) });
          if (z.w >= 9) drinks.push({ kind: 'water', o: add({ type: 'cooler', x: z.x + 6, y: row(0), w: 1, d: 1, block: true, removable: true }) });
          lights.push({ x: z.x + 5.5, y: row(0) + 0.5, z: 1, r: 2, kind: 'vending' });
        }
      } else if (z.kind === 'game') {
        // a snooker table under green bank lamps; cues on the wall, a high table to watch from
        const row = (k) => (back ? z.y + k : z.y + z.d - 1 - k);
        const tx = z.x + Math.floor((z.w - 3) / 2), ty = z.y + 2;
        add({ type: 'pooltable', x: tx, y: ty, w: 3, d: 2, block: true, reach: 3 });   // E anywhere round it = play (app.js "pool")
        for (const sp of [{ x: tx - 0.45, y: ty + 1, dir: 'E' }, { x: tx + 3.45, y: ty + 1, dir: 'W' }, { x: tx + 1.5, y: ty - 0.45, dir: 'S' }, { x: tx + 1.5, y: ty + 2.45, dir: 'N' }]) spots.push({ ...sp, cue: true });
        add({ type: 'cuerack', x: z.x + 1, y: row(0), w: 1, d: 1, block: true, removable: true });
        add({ type: 'hightable', x: z.x + z.w - 3, y: row(0), w: 2, d: 1, block: true, removable: true });
        for (const sx of [z.x + z.w - 2.5, z.x + z.w - 1.5]) {
          const sy = row(1) + 0.5;
          add({ type: 'stool', x: Math.floor(sx), y: Math.floor(sy), w: 1, d: 1, cx: sx, cy: sy });
          spots.push({ x: sx, y: sy, dir: back ? 'N' : 'S', sit: true, high: true });
        }
        add({ type: 'lamp', x: z.x, y: row(0), w: 1, d: 1, block: true, removable: true });
        add({ type: 'plant', x: z.x + z.w - 1, y: row(z.d - 1), w: 1, d: 1, block: true, removable: true, v: 2 });
        lights.push({ x: tx + 1.5, y: ty + 1, z: 1.2, r: 3, kind: 'warm' }, { x: z.x + 0.5, y: row(0) + 0.5, z: 1.5, r: 2, kind: 'warm' });
        z.poolTable = { x: tx, y: ty };
        if (ring || atrium) { add({ type: 'arcade', x: z.x, y: row(z.d - 1), w: 1, d: 1, block: true, removable: true }); lights.push({ x: z.x + 0.5, y: row(z.d - 1) + 0.5, z: 1, r: 1.8, kind: 'arcade' }); }
      } else if (z.kind === 'relax') {
        // dim and quiet: an aquarium glowing on the far side, recliners facing it, cushions round a candle table
        const row = (k) => (back ? z.y + k : z.y + z.d - 1 - k);
        add({ type: 'rug', x: z.x + 1, y: z.y + 1, w: z.w - 2, d: z.d - 2, flat: true, tone: 'relax' });
        add({ type: 'aquarium', x: z.x + 2, y: row(0), w: 2, d: 1, block: true });
        add({ type: 'lantern', x: z.x + 1, y: row(0), w: 1, d: 1, block: true, removable: true });
        add({ type: 'lantern', x: z.x + 4, y: row(0), w: 1, d: 1, block: true, removable: true });
        add({ type: 'plant', x: z.x, y: row(0), w: 1, d: 1, block: true, removable: true, v: 0 });
        add({ type: 'plant', x: z.x + z.w - 1, y: row(z.d - 1), w: 1, d: 1, block: true, removable: true, v: 2 });
        add({ type: 'lamp', x: z.x + z.w - 1, y: row(0), w: 1, d: 1, block: true, removable: true });
        for (const lx of [z.x + 2, z.x + 3]) {
          add({ type: 'recliner', x: lx, y: row(2), w: 1, d: 1, block: true, face: back ? 'N' : 'S', color: lx === z.x + 2 ? '#6c5a8f' : '#4f6b8a' });
          spots.push({ x: lx + 0.5, y: row(2) + 0.5, dir: back ? 'N' : 'S', sit: true, sofa: true, relax: true });
        }
        const lt = z.x + z.w - 3;
        add({ type: 'lowtable', x: lt, y: row(2), w: 1, d: 1, block: true, removable: true });
        for (const [cx, cy, dir, col] of [[lt - 0.5, row(2) + 0.5, 'E', '#d9a35b'], [lt + 1.5, row(2) + 0.5, 'W', '#7aa58a'], [lt + 0.5, row(back ? 1 : 3) + 0.5, back ? 'S' : 'N', '#b87a9c']]) {
          add({ type: 'cushion', x: Math.floor(cx), y: Math.floor(cy), w: 1, d: 1, cx, cy, color: col, flat: true });
          spots.push({ x: cx, y: cy, dir, sit: true, low: true, relax: true });
        }
        lights.push({ x: z.x + 3, y: row(0) + 0.5, z: 1, r: 2.6, kind: 'aqua' }, { x: lt + 0.5, y: row(2) + 0.5, z: 0.6, r: 1.6, kind: 'warm' });
        for (const lx of [z.x + 1, z.x + 4]) lights.push({ x: lx + 0.5, y: row(0) + 0.5, z: 0.8, r: 1.6, kind: 'warm' });
        lights.push({ x: z.x + z.w - 0.5, y: row(0) + 0.5, z: 1.5, r: 2.2, kind: 'warm' });
      } else if (z.kind === 'news') {
        // a tholos: a round glass room ringed by columns, marble floor; the news board on the far side faces the door
        const cx = z.x + z.w / 2, cy = z.y + z.d / 2, r = Math.min(z.w, z.d) / 2 - 0.35;
        z.th = { cx, cy, r, H: 2.1, door: z.row === 0 ? 90 : -90 };
        for (let y = z.y; y < z.y + z.d; y++) for (let x = z.x; x < z.x + z.w; x++) {
          const dx = x + 0.5 - cx, dy = y + 0.5 - cy, dist = Math.hypot(dx, dy);
          const ang = (Math.atan2(dy, dx) * 180) / Math.PI;
          if (dist > r - 0.6 && dist < r + 0.55 && Math.abs(((ang - z.th.door + 540) % 360) - 180) > 24) newsRing.push([x, y]);
        }
        add({ type: 'tholosfloor', x: z.x, y: z.y, w: z.w, d: z.d, flat: true, th: z.th });
        const bx = Math.floor(cx) - 1, byy = z.row === 0 ? Math.floor(cy - r + 0.75) : Math.floor(cy + r - 1.75);
        newsBoard = add({ type: 'newsboard', x: bx, y: byy, w: 2, d: 1, block: true, face: z.row === 0 ? 'S' : 'N' });
        for (const [bxx, dir] of [[Math.floor(cx) - 2, 'E'], [Math.floor(cx) + 2, 'W']]) {
          add({ type: 'bench', x: bxx, y: Math.floor(cy) - 1, w: 1, d: 2, block: true, face: 'E' });
          for (const k of [0, 1]) spots.push({ x: bxx + 0.5 + (dir === 'E' ? -0.05 : 0.05), y: Math.floor(cy) - 0.5 + k, dir, sit: true, bench: true });
        }
        for (const [px, py] of [[z.x, z.y], [z.x + z.w - 1, z.y], [z.x, z.y + z.d - 1], [z.x + z.w - 1, z.y + z.d - 1]]) add({ type: 'plant', x: px, y: py, w: 1, d: 1, block: true, removable: true, v: (px + py) % 3 });
        lights.push({ x: cx, y: cy, z: 1.6, r: 3.2, kind: 'warm' }, { x: bx + 1, y: byy + 0.5, z: 1.4, r: 2.2, kind: 'tv' });
      } else if (z.kind === 'temple') {
        // the colossal Zeus enthroned at the far end, an altar with an undying flame before him, a crimson carpet to the door
        const row = (k) => (back ? z.y + k : z.y + z.d - 1 - k);
        const cx = z.x + Math.floor(z.w / 2);
        // drawn whole (no slices, so no seams), ordered by its front-left tile: anyone in front of it is drawn after
        const god = add({ type: 'colossus', x: cx - 2, y: back ? z.y : z.y + z.d - 2, w: 4, d: 2, block: true }); god.ax = god.x;
        for (const bx of [cx - 3, cx + 2]) { add({ type: 'brazier', x: bx, y: row(0), w: 1, d: 1, block: true }); lights.push({ x: bx + 0.5, y: row(0) + 0.5, z: 1, r: 2, kind: 'warm' }); }
        for (const [px, py] of [[z.x + 1, row(1)], [z.x + z.w - 2, row(1)], [z.x + 1, row(4)], [z.x + z.w - 2, row(4)]]) add({ type: 'column', x: px, y: py, w: 1, d: 1, block: true, removable: true, big: true, ivy: py === row(1) });
        const altar = add({ type: 'altar', x: cx - 1, y: row(3), w: 2, d: 1, block: true }); altar.ax = altar.x;
        templeAltar = altar;   // pray here: Zeus opens the plugin shop too
        add({ type: 'rug', x: cx - 1, y: back ? z.y + 4 : z.y, w: 2, d: z.d - 4, flat: true, tone: 'temple' });
        add({ type: 'amphora', x: z.x, y: row(0), w: 1, d: 1, block: true, removable: true, v: 0 });
        add({ type: 'amphora', x: z.x + z.w - 1, y: row(0), w: 1, d: 1, block: true, removable: true, v: 1 });
        for (const [sx, dir] of [[cx - 1.5, back ? 'N' : 'S'], [cx + 1.5, back ? 'N' : 'S'], [z.x + 2.5, back ? 'N' : 'S'], [z.x + z.w - 2.5, back ? 'N' : 'S']]) spots.push({ x: sx, y: row(sx === cx - 1.5 || sx === cx + 1.5 ? 3 : 2) + 0.5, dir, temple: true });
        lights.push({ x: cx, y: row(1), z: 2.2, r: 4.4, kind: 'warm' }, { x: cx, y: row(3) + 0.5, z: 1.2, r: 2.4, kind: 'warm' });
        z.throne = { x: cx, y: row(1) };
      } else if (z.kind === 'pantry') {
        drinks.push({ kind: 'coffee', o: add({ type: 'counter', x: z.x, y: by, w: 4, d: 1, block: true }) });
        add({ type: 'fridge', x: z.x + 4, y: by, w: 1, d: 1, block: true });
        drinks.push({ kind: 'soda', o: add({ type: 'vending', x: z.x + 5, y: by, w: 1, d: 1, block: true }) });
        drinks.push({ kind: 'water', o: add({ type: 'cooler', x: z.x + 6, y: by, w: 1, d: 1, block: true, removable: true }) });
        if (z.w >= 8) trashes.push(add({ type: 'trash', x: z.x + 7, y: by, w: 1, d: 1, block: true }));
        const ty = back ? z.y + 3 : z.y + 2;
        add({ type: 'hightable', x: z.x + 2, y: ty, w: 2, d: 1, block: true, removable: true });
        for (const [sx, sy, dir] of [[z.x + 2.5, ty - 0.5, 'S'], [z.x + 3.5, ty - 0.5, 'S'], [z.x + 2.5, ty + 1.5, 'N'], [z.x + 3.5, ty + 1.5, 'N']]) {
          add({ type: 'stool', x: Math.floor(sx), y: Math.floor(sy), w: 1, d: 1, cx: sx, cy: sy });
          spots.push({ x: sx, y: sy, dir, sit: true, high: true });
        }
        spots.push({ x: z.x + 1.5, y: back ? z.y + 1.5 : z.y + z.d - 2.5, dir: back ? 'N' : 'S' });
        spots.push({ x: z.x + 4.5, y: back ? z.y + 1.5 : z.y + z.d - 2.5, dir: back ? 'N' : 'S' });
        add({ type: 'amphora', x: z.x + z.w - 1, y: back ? z.y + z.d - 1 : z.y, w: 1, d: 1, block: true, removable: true, v: 1 });
        lights.push({ x: z.x + 5.5, y: by + 0.5, z: 1, r: 2, kind: 'vending' });
      } else if (z.kind === 'lounge' && atrium) {
        // the round lounge: a ring of coral and gold cushions round a low table, plants at the corners
        const cx = z.x + z.w / 2, cy = z.y + z.d / 2;
        add({ type: 'rug', x: z.x + 1, y: z.y + 1, w: z.w - 2, d: z.d - 2, flat: true, tone: 'relax' });
        add({ type: 'lowtable', x: Math.floor(cx), y: Math.floor(cy), w: 1, d: 1, block: true });
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2, px = cx + 0.5 + Math.cos(a) * 2.7, py = cy + 0.5 + Math.sin(a) * 2.7;
          add({ type: 'cushion', x: Math.floor(px), y: Math.floor(py), w: 1, d: 1, cx: px, cy: py, color: i % 2 ? '#ff6b5a' : '#ffc845', flat: true });
          const tx = -Math.cos(a), ty = -Math.sin(a), dir = Math.abs(tx) > Math.abs(ty) ? (tx > 0 ? 'E' : 'W') : ty > 0 ? 'S' : 'N';
          if (i % 2 === 0) spots.push({ x: px, y: py, dir, sit: true, low: true });
        }
        for (const [px, py] of [[z.x, z.y], [z.x + z.w - 1, z.y], [z.x + z.w - 1, z.y + z.d - 1], [z.x, z.y + z.d - 1]]) add({ type: 'plant', x: px, y: py, w: 1, d: 1, block: true, removable: true, v: (px + py) % 3 });
        lights.push({ x: cx + 0.5, y: cy + 0.5, z: 0.8, r: 3, kind: 'warm' });
      } else {
        const ty = back ? z.y : z.y + z.d - 1;
        add({ type: 'rug', x: z.x + 1, y: z.y + 1, w: 5, d: 4, flat: true });
        add({ type: 'tv', x: z.x + 2, y: back ? z.y : z.y + 1, w: 2, d: 1, block: true });
        const sy = back ? z.y + 3 : z.y + 4;
        add({ type: 'sofa', x: z.x + 1, y: sy, w: 4, d: 1, block: true, face: 'N' });
        for (let i = 0; i < 3; i++) spots.push({ x: z.x + 1.8 + i * 1.2, y: sy + 0.45, dir: 'N', sit: true, sofa: true });
        add({ type: 'beanbag', x: z.x + 6, y: z.y + 2, w: 1, d: 1, color: '#ff8a5c' });
        add({ type: 'beanbag', x: z.x + 7, y: z.y + 3, w: 1, d: 1, color: '#5ec2ff' });
        spots.push({ x: z.x + 6.5, y: z.y + 2.5, dir: 'S', sit: true, low: true });
        spots.push({ x: z.x + 7.5, y: z.y + 3.5, dir: 'W', sit: true, low: true });
        add({ type: 'arcade', x: z.x + z.w - 1, y: ty, w: 1, d: 1, block: true, removable: true });
        spots.push({ x: z.x + z.w - 1.5, y: back ? z.y + 1.5 : z.y + z.d - 1.5, dir: back ? 'N' : 'S' });
        add({ type: 'brazier', x: z.x, y: back ? z.y + z.d - 1 : z.y, w: 1, d: 1, block: true, removable: true });
        add({ type: 'shelf', x: z.x + 5, y: ty, w: 2, d: 1, block: true, removable: true });
        lights.push({ x: z.x + 0.5, y: (back ? z.y + z.d - 1 : z.y) + 0.5, z: 1.5, r: 2.4, kind: 'warm' });
        lights.push({ x: z.x + z.w - 0.5, y: ty + 0.5, z: 1, r: 1.8, kind: 'arcade' });
        lights.push({ x: z.x + 3, y: (back ? z.y : z.y + 1) + 0.6, z: 1, r: 2, kind: 'tv' });
      }
    }
    // door frames with name signs, and pendant lamps
    for (const f of world_doorFrames) {
      const o = add({ type: 'sign', x: f.x, y: f.line, w: f.w, d: 1, dx: f.x, dw: f.w, line: f.line, text: f.text, color: f.color });
      o.ax = f.x + f.w - 1; o.ay = Math.min(f.line, H - 1);
    }
    for (const z of zones) {
      if (z.kind === 'meeting') {
        for (const px of [z.x + 3.5, z.x + 6.5]) { const o = add({ type: 'pendant', x: Math.floor(px), y: z.y + 3, w: 1, d: 1, cx: px, cy: z.y + 3, keySub: 2.9 }); o.ax = Math.floor(px); o.ay = z.y + 3; lights.push({ x: px, y: z.y + 3, z: 1.2, r: 2.4, kind: 'warm' }); }
      } else if (z.kind === 'lounge') {
        const sy = z.row === 0 ? z.y + 2 : z.y + 3;
        const o = add({ type: 'pendant', x: z.x + 3, y: sy, w: 1, d: 1, cx: z.x + 3, cy: sy, keySub: 2.9 }); o.ax = z.x + 3; o.ay = sy;
      } else if (z.kind === 'game' && z.poolTable) {
        for (const dx of [0.8, 2.2]) { const px = z.poolTable.x + dx, py = z.poolTable.y + 1; const o = add({ type: 'pendant', x: Math.floor(px), y: Math.floor(py), w: 1, d: 1, cx: px, cy: py, keySub: 2.9, shade: '#2f8f5b', low: true }); o.ax = Math.floor(px); o.ay = Math.floor(py); }
      } else if (z.kind === 'cafe') {
        for (const o0 of objects.filter((o) => o.type === 'bistro' && o.x >= z.x && o.x < z.x + z.w && o.y >= z.y && o.y < z.y + z.d)) { const o = add({ type: 'pendant', x: o0.x, y: o0.y, w: 1, d: 1, cx: o0.x + 0.5, cy: o0.y + 0.5, keySub: 2.9, shade: '#2b2b30' }); o.ax = o0.x; o.ay = o0.y; }
      } else if (z.kind === 'pantry') {
        const ty = z.row === 0 ? z.y + 3 : z.y + 2;
        const o = add({ type: 'pendant', x: z.x + 3, y: ty, w: 1, d: 1, cx: z.x + 3, cy: ty + 0.5, keySub: 2.9 }); o.ax = z.x + 3; o.ay = ty;
      }
    }

    for (const z of zones) if (z.stair) {
      const st = z.stair;
      const base = Math.min(0, st.L); add({ type: 'stairs', flat: true, x: st.x, y: st.y, w: st.w, d: 1, z0: -base, z1: st.L - base, dir: st.dir });
    }
    // the test tower (CI light) at the end of the first corridor
    // the lift down to the village, at the west end of the first corridor
    let lift = corridors.length ? add({ type: 'elevator', x: 0, y: corridors[0] + 1, w: 1, d: 1, block: true }) : null;
    if (lift) lights.push({ x: 0.5, y: lift.y + 0.5, z: 2.4, r: 1.6, kind: 'warm' });
    if (corridors.length) {
      ciTower = add({ type: 'citower', x: W - 1, y: corridors[0], w: 1, d: 1, block: true });
      lights.push({ x: W - 0.5, y: corridors[0] + 0.5, z: 2.1, r: 2.6, kind: 'ci' });
    }
    // corridor plants
    corridors.forEach((cy, i) => {
      add({ type: i % 2 ? 'column' : 'statue', x: i % 2 ? W - 1 : 0, y: cy, w: 1, d: 1, block: true, removable: true, v: 1, ivy: true });
      add({ type: i % 2 ? 'statue' : 'column', x: i % 2 ? 0 : W - 1, y: cy + CORR - 1, w: 1, d: 1, block: true, removable: true, v: 1, ivy: true });
      for (let x = 3; x < W - 2; x += 6) lights.push({ x, y: cy + 1.5, z: 0, r: 3.2, kind: 'ceiling' });
    });

    if (ring) { const rf = ringFurnish(ring, zones, { add, spots, lights, trashes }); lift = rf.lift; ciTower = rf.ciTower; newsBoard = rf.newsBoard; gardenTree = rf.gardenTree; }
    let halo = null;
    if (atrium) { const af = atriumFurnish(atrium, zones, { add, spots, lights, trashes }); lift = af.lift; ciTower = af.ciTower; newsBoard = af.newsBoard; codeTable = af.codeTable; halo = af.halo || null; }
    const world = { W, H, d0, CORR, corridors, zones, tiles, edges, objects, seats, spots, meetingSeats, lights, lightPanel, ring };
    if (ring) world.top = 7.2;
    if (atrium) Object.assign(world, { atrium, halo, top: WALL_H + ATRIUM.EL[0] + 0.4 });
    world.rebuildBlock = () => {
      world.block = tiles.map((row) => row.map(() => false));
      for (const o of objects) if (o.block) for (let i = 0; i < o.w; i++) for (let j = 0; j < o.d; j++) if (world.block[o.y + j]) world.block[o.y + j][o.x + i] = true;
      for (const [x, y] of newsRing) world.block[y][x] = true;
      if (ring) for (const [x, y] of ring.block) world.block[y][x] = true;
    };
    world.rebuildBlock();
    const startX = ring ? ring.start.x : atrium ? atrium.start.x : Math.floor(W / 2), startY = ring ? ring.start.y : atrium ? atrium.start.y : d0 + 1;
    for (let guard = 0; guard < 40; guard++) {
      const reach = flood(world, startX, startY);
      const need = [...Object.values(seats), ...meetingSeats, ...spots].map((s) => [s.tx != null ? s.tx : Math.floor(s.x), s.ty != null ? s.ty : Math.floor(s.y)]);
      const ok = ([x, y]) => (reach[y] && reach[y][x]) || [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => reach[y + dy] && reach[y + dy][x + dx] && !world.block[y + dy][x + dx]);
      if (need.every(ok)) break;
      const idx = objects.map((o, i) => (o.removable ? i : -1)).filter((i) => i >= 0).pop();
      if (idx === undefined) break;
      objects.splice(idx, 1);
      world.rebuildBlock();
    }
    // what depends on the furniture: worked out again whenever your own pieces or the season's decorations change (placeExtras)
    world.finish = () => {
      const objs = world.objects;
      world.byTile = new Map();
      for (const o of objs) {
        const k = `${o.ax},${o.ay}`;
        if (!world.byTile.has(k)) world.byTile.set(k, []);
        world.byTile.get(k).push(o);
      }
      const reserved = new Set([...Object.values(seats), ...meetingSeats].map((s) => `${s.tx},${s.ty}`));
      world.walk = [];
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const zz = tiles[y][x].zone;
        if (!world.block[y][x] && !reserved.has(`${x},${y}`) && !(zz && zz.kind === 'meeting')) world.walk.push({ x, y, zone: zz });
      }
      world.trashes = trashes.filter((o) => objs.includes(o));
      world.surfaces = objs.filter((o) => o.type === 'desk' || o.type === 'bossdesk' || o.type === 'hightable' || o.type === 'bistro');
      world.playerSeats = [
        ...(bossSeat ? [bossSeat] : []),
        ...meetingSeats.map((m, i) => ({ x: m.x, y: m.y, dir: m.dir, chair: m.chair, meetIdx: i })),
        ...world.spots.filter((p) => p.sit).map((p) => ({ x: p.x, y: p.y, dir: p.dir, spot: p, high: p.high, low: p.low, chair: p.chair })),
        ...Object.entries(seats).map(([id, st]) => ({ x: st.x, y: st.y, dir: 'N', chair: st.chair, owner: id, out: [st.tx, st.ty + 1] })),
      ];
    };
    world.finish();
    world.skyline = makeSkyline(W, H);
    world.meetingZone = zones.find((z) => z.kind === 'meeting');
    Object.assign(world, { newsBoard: objects.includes(newsBoard) ? newsBoard : null, lift, shop: templeAltar, bossDesk, costBoard, aiBoard, wallCal, guideShelf, gardenTree, codeTable, ciTower: objects.includes(ciTower) ? ciTower : null });
    world.drinks = drinks.filter((d) => objects.includes(d.o));
    world.start = { x: startX + 0.5, y: startY + 0.5 };
    world.rows = rows.length;
    return world;
  }

  function passable(world, ax, ay, bx, by) {
    if (bx < 0 || by < 0 || bx >= world.W || by >= world.H) return false;
    if (world.block[by][bx]) return false;
    if (ax !== bx && world.edges.has(`${Math.max(ax, bx)},${ay},W`)) return false;
    if (ay !== by && world.edges.has(`${ax},${Math.max(ay, by)},N`)) return false;
    return true;
  }
  function nearestFree(world, tx, ty) {
    for (let r = 0; r <= 3; r++) {
      let best = null, bd = 1e9;
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = tx + dx, y = ty + dy;
        if (world.block[y] && world.block[y][x] === false) { const d = dx * dx + dy * dy; if (d < bd) { bd = d; best = [x, y]; } }
      }
      if (best) return best;
    }
    return null;
  }

  function flood(world, sx, sy) {
    const seen = world.tiles.map((r) => r.map(() => false));
    const q = [[sx, sy]];
    seen[sy][sx] = true;
    while (q.length) {
      const [x, y] = q.shift();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (ny < 0 || ny >= world.H || nx < 0 || nx >= world.W || seen[ny][nx]) continue;
        if (!passable(world, x, y, nx, ny)) continue;
        seen[ny][nx] = true;
        q.push([nx, ny]);
      }
    }
    return seen;
  }
  function findPath(world, sx, sy, tx, ty) {
    const W = world.W, H = world.H;
    if (sx === tx && sy === ty) return [];
    if (tx < 0 || ty < 0 || tx >= W || ty >= H || sx < 0 || sy < 0 || sx >= W || sy >= H) return null;
    const prev = new Int32Array(W * H).fill(-1);
    const start = sy * W + sx, goal = ty * W + tx;
    prev[start] = start;
    const q = [start];
    let head = 0;
    while (head < q.length) {
      const cur = q[head++];
      if (cur === goal) break;
      const x = cur % W, y = (cur / W) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const n = ny * W + nx;
        if (prev[n] !== -1) continue;
        const isGoal = n === goal;
        if (!isGoal && !passable(world, x, y, nx, ny)) continue;
        if (isGoal) {
          if (ax(nx, x, y, ny)) continue;
        }
        prev[n] = cur;
        q.push(n);
      }
    }
    function ax(nx, x, y, ny) { // goal tile may be blocked (seat in chair tile is fine), but walls still count
      if (nx !== x && world.edges.has(`${Math.max(x, nx)},${y},W`)) return true;
      if (ny !== y && world.edges.has(`${x},${Math.max(y, ny)},N`)) return true;
      return false;
    }
    if (prev[goal] === -1) return null;
    const out = [];
    for (let c = goal; c !== start; c = prev[c]) out.push({ x: (c % W) + 0.5, y: ((c / W) | 0) + 0.5 });
    return out.reverse();
  }

  /* ================= the heavens: Olympus above a sea of cloud ================= */

  // What the outer windows look out on: far snowy peaks (Olympus crowned with a golden temple) and cloud isles carrying shrines.
  /* ================= your own furniture (config.office.decor) and the season's decorations ================= */
  // pieces you can put down in decor mode; drawn by drawObject like the built-in ones; w x d before turning (r)
  const DECOR = {
    speaker: { name: 'ลำโพง', vs: 2 },
    plant: { name: 'ต้นไม้กระถาง', vs: 3 },
    vpot: { name: 'กระถางดอกไม้', vs: 3 },
    bougain: { name: 'เฟื่องฟ้า' },
    olive: { name: 'ต้นมะกอก' },
    cypress: { name: 'ต้นสนไซเปรส', vs: 3 },
    lamp: { name: 'โคมตั้งพื้น', light: [1.5, 2.2, 'warm'] },
    lantern: { name: 'โคมเตี้ย', light: [0.8, 1.6, 'warm'] },
    brazier: { name: 'กระถางไฟ', light: [1.2, 2.2, 'warm'] },
    column: { name: 'เสากรีก', vs: 2 },
    statue: { name: 'รูปปั้นเทพ', vs: 2 },
    amphora: { name: 'แจกันกรีก', vs: 2 },
    shelf: { name: 'ชั้นหนังสือ', w: 2 },
    cabinet: { name: 'ตู้เอกสาร' },
    whiteboard: { name: 'ไวท์บอร์ด' },
    arcade: { name: 'ตู้เกม', light: [1, 1.8, 'arcade'] },
    aquarium: { name: 'ตู้ปลา', w: 2, light: [1, 2.6, 'aqua'] },
    bench: { name: 'ม้านั่ง', w: 2, rot: true },
    beanbag: { name: 'บีนแบ็ก', vs: 4 },
    trash: { name: 'ถังขยะ' },
    rug: { name: 'พรม', w: 3, d: 2, rot: true, flat: true, vs: 3 },
  };
  const BEANBAGS = ['#ff8a5c', '#5ec2ff', '#7fd17a', '#b28cff'];
  const RUG_TONES = ['', 'relax', 'home'];
  // the season's pieces (light colour as "r,g,b")
  const FEST_ITEMS = {
    xmastree: { light: [1.6, 2.4, '255,214,110'] }, gifts: {}, balloons: {}, mandarin: {}, oong: {},
    redlantern: { light: [1.8, 2.2, '255,90,70'] }, pumpkin: { light: [0.4, 1.6, '255,150,50'] }, krathong: { light: [0.8, 2, '255,180,90'] },
  };
  const FESTS = {
    newyear: { name: 'ปีใหม่', icon: '🎆', main: 'balloons', accent: 'gifts', fireworks: true, hello: ['สวัสดีปีใหม่ 🎉', 'Happy New Year!', 'ปีนี้ขอ deploy ผ่านทุกรอบ 🎆'] },
    cny: { name: 'ตรุษจีน', icon: '🧧', main: 'redlantern', accent: 'mandarin', hello: ['ซินเจียยู่อี่ 🧧', 'ซินนี้ฮวดไช้', 'อั่งเปาอยู่ไหน 😆'] },
    songkran: { name: 'สงกรานต์', icon: '💦', main: 'oong', accent: 'oong', accentV: 1, hello: ['สุขสันต์วันสงกรานต์ 💦', 'รดน้ำขอพรหน่อย 🙏', 'ระวังโดนสาดน้ำนะ 💦'] },
    halloween: { name: 'ฮาโลวีน', icon: '🎃', main: 'pumpkin', accent: 'pumpkin', accentV: 1, hello: ['Trick or treat 🎃', 'บั๊กหลอนอีกแล้ว 👻', 'ระวังผีใน production 👻'] },
    loykrathong: { name: 'ลอยกระทง', icon: '🪷', main: 'krathong', accent: 'krathong', accentV: 1, fireworks: true, hello: ['ไปลอยกระทงกัน 🪷', 'ขอให้บั๊กลอยไปกับกระทง', 'คืนนี้พระจันทร์เต็มดวง 🌕'] },
    christmas: { name: 'คริสต์มาส', icon: '🎄', main: 'xmastree', accent: 'gifts', hello: ['Merry Christmas 🎄', 'ซานต้ามาส่งของขวัญ 🎁', 'ขอ feature ใหม่เป็นของขวัญ'] },
  };
  const CNY = { 2026: '02-17', 2027: '02-06', 2028: '01-26', 2029: '02-13', 2030: '02-03', 2031: '01-23', 2032: '02-11', 2033: '01-31', 2034: '02-19', 2035: '02-08' };
  const BKK_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' });
  const dayNo = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / 864e5;
  // Loy Krathong = the full moon of the 12th Thai month: the first full moon on or after 1 November (Bangkok), as a day number
  function loyKrathong(y) {
    const SYN = 29.530588853, ref = Date.UTC(2000, 0, 21, 4, 40) / 864e5;   // a known full moon
    const from = Date.UTC(y, 10, 1) / 864e5 - 7 / 24;
    return Math.floor(ref + Math.ceil((from - ref) / SYN) * SYN + 7 / 24);
  }
  function festivalOn(date = new Date()) {
    const s = BKK_DAY.format(date), y = +s.slice(0, 4), md = +s.slice(5, 7) * 100 + +s.slice(8, 10), today = dayNo(s);
    if (md >= 1201 && md <= 1226) return 'christmas';
    if (md >= 1227 || md <= 103) return 'newyear';
    if (md >= 410 && md <= 416) return 'songkran';
    if (md >= 1025 && md <= 1031) return 'halloween';
    const lk = loyKrathong(y) - today;
    if (lk >= -1 && lk <= 3) return 'loykrathong';
    const cny = CNY[y] ? dayNo(`${y}-${CNY[y]}`) - today : null;
    if (cny != null && cny >= -4 && cny <= 3) return 'cny';
    return null;
  }

  function decorObject(it, ax, ay) {
    const def = DECOR[it.t] || FEST_ITEMS[it.t] || {};
    const turn = def.rot && it.r;
    const w = turn ? def.d || 1 : def.w || 1, d = turn ? def.w || 1 : def.d || 1;
    const o = { type: it.t, x: ax, y: ay, w, d, v: it.v || 0, extra: true, block: !def.flat, flat: !!def.flat };
    o.ax = ax + w - 1; o.ay = ay + d - 1;
    if (it.t === 'bench') o.face = turn ? 'E' : 'N';
    if (it.t === 'beanbag') o.color = BEANBAGS[o.v % BEANBAGS.length];
    if (it.t === 'rug') o.tone = RUG_TONES[o.v % RUG_TONES.length];
    if (it.t === 'column') o.ivy = o.v % 2 === 1;
    return o;
  }
  // somewhere to sit: people take a bench or a beanbag you put down like any other spot
  function decorSpots(o) {
    if (o.type === 'bench') return [0, 1].map((k) => (o.face === 'N' ? { x: o.x + 0.5 + k, y: o.y + 0.45, dir: 'N' } : { x: o.x + 0.45, y: o.y + 0.5 + k, dir: 'E' })).map((s) => ({ ...s, sit: true, bench: true, extra: true }));
    if (o.type === 'beanbag') return [{ x: o.x + 0.5, y: o.y + 0.5, dir: 'S', sit: true, low: true, extra: true }];
    return [];
  }
  // the tiles just inside a door stay clear
  function doorFront(world, z, x, y) {
    if (world.ring) return !!z.gap && Math.hypot(x + 0.5 - z.gap.x, y + 0.5 - z.gap.y) < 2.6;
    if (world.kind === 'village' || !z.door || x < z.door.x || x >= z.door.x + z.door.w) return false;
    return (z.row > 0 && y === z.y) || (z.row < world.rows - 1 && y === z.y + z.d - 1);
  }
  // tiles taken by furniture, seats, spots and the fronts of the things you use (E)
  function occupancy(world) {
    const solid = new Set(), flat = new Set();
    for (const o of world.objects) {
      if (o.type === 'sign' || o.type === 'pendant' || o.type === 'homewall') continue;
      const set = o.flat ? flat : solid;
      for (let j = 0; j < (o.d || 1); j++) for (let i = 0; i < (o.w || 1); i++) set.add(`${o.x + i},${o.y + j}`);
    }
    for (const s of world.spots) solid.add(`${Math.floor(s.x)},${Math.floor(s.y)}`);
    for (const st of [...Object.values(world.seats), ...world.meetingSeats]) { solid.add(`${st.tx},${st.ty}`); solid.add(`${st.tx},${st.ty + 1}`); }
    for (const ps of world.playerSeats || []) { solid.add(`${Math.floor(ps.x)},${Math.floor(ps.y)}`); if (ps.out) solid.add(`${ps.out[0]},${ps.out[1]}`); }
    const used = [world.lift, world.bossDesk, world.ciTower, world.costBoard, world.aiBoard, world.wallCal, world.guideShelf, world.codeTable, world.shop, world.lightPanel, world.newsBoard, world.homeTv, world.mail, ...(world.drinks || []).map((d) => d.o), ...(world.trashes || [])];
    for (const o of used) if (o) for (let i = -1; i <= o.w; i++) solid.add(`${o.x + i},${o.y + o.d}`);
    return { solid, flat };
  }
  function footprintOk(world, o, occ, zone) {
    for (let j = 0; j < o.d; j++) for (let i = 0; i < o.w; i++) {
      const x = o.x + i, y = o.y + j;
      if (x < 0 || y < 0 || x >= world.W || y >= world.H) return false;
      const t = world.tiles[y][x];
      if (zone !== undefined && t.zone !== zone) return false;
      if (o.flat) { if (occ.flat.has(`${x},${y}`)) return false; continue; }
      if (world.block[y][x] || occ.solid.has(`${x},${y}`)) return false;
      if (t.zone && doorFront(world, t.zone, x, y)) return false;
    }
    return true;
  }
  // everyone can still get to every seat, spot and chair
  function reachOk(world) {
    const reach = flood(world, Math.floor(world.start.x), Math.floor(world.start.y));
    const need = [...Object.values(world.seats), ...world.meetingSeats, ...world.spots, ...(world.playerSeats || [])].map((s) => [s.tx != null ? s.tx : Math.floor(s.x), s.ty != null ? s.ty : Math.floor(s.y)]);
    return need.every(([x, y]) => (reach[y] && reach[y][x]) || [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => reach[y + dy] && reach[y + dy][x + dx] && !world.block[y + dy][x + dx]));
  }
  // where the season's pieces go: the edges of these rooms (corners first), the village has its own places
  const FEST_PLAN = [['garden', ['main', 'accent', 'accent']], ['boss', ['main']], ['lounge', ['accent']], ['cafe', ['accent']], ['pantry', ['accent']], ['meeting', ['accent']], ['relax', ['accent']], ['dept', ['accent']]];
  const FEST_VILLAGE = [['main', 16, 16], ['main', 24, 12], ['accent', 21, 12], ['accent', 7, 4], ['accent', 19, 4]];
  function placeExtras(world, decor, fest) {
    const objs = world.objects;
    for (let i = objs.length - 1; i >= 0; i--) if (objs[i].extra) objs.splice(i, 1);
    for (let i = world.spots.length - 1; i >= 0; i--) if (world.spots[i].extra) world.spots.splice(i, 1);
    for (let i = world.lights.length - 1; i >= 0; i--) if (world.lights[i].extra) world.lights.splice(i, 1);
    world.rebuildBlock();
    world.finish();
    const put = (it, x, y, zone) => {
      const o = decorObject(it, x, y);
      if (!footprintOk(world, o, occupancy(world), zone)) return null;
      const sp = decorSpots(o);
      objs.push(o); world.spots.push(...sp);
      if (o.block) {
        world.rebuildBlock();
        if (!reachOk(world)) { objs.pop(); world.spots.splice(world.spots.length - sp.length, sp.length); world.rebuildBlock(); return null; }
      }
      const L = (DECOR[o.type] || FEST_ITEMS[o.type]).light;
      if (L) world.lights.push({ x: o.x + o.w / 2, y: o.y + o.d / 2, z: L[0], r: L[1], kind: L[2].includes(',') ? 'fest' : L[2], col: L[2].includes(',') ? L[2] : undefined, extra: true });
      return o;
    };
    world.decorBad = 0;
    if (world.kind !== 'village') (decor || []).forEach((it, i) => {
      const z = DECOR[it.t] && world.zones.find((q) => q.id === it.z);
      const o = z && put(it, z.x + (it.x | 0), z.y + (it.y | 0), z);
      if (o) o.decorIdx = i; else world.decorBad++;
    });
    const F = FESTS[fest];
    if (F) {
      const item = (k) => ({ t: F[k], v: k === 'accent' ? F.accentV || 0 : 0 });
      if (world.kind === 'village') for (const [k, x, y] of FEST_VILLAGE) { const o = put(item(k), x, y); if (o) o.fest = fest; }
      else for (const [kind, ks] of FEST_PLAN) for (const z of world.zones.filter((q) => q.kind === kind)) {
        const edge = [];
        for (let y = z.y; y < z.y + z.d; y++) for (let x = z.x; x < z.x + z.w; x++) {
          const ex = x === z.x || x === z.x + z.w - 1, ey = y === z.y || y === z.y + z.d - 1;
          if (ex || ey) edge.push({ x, y, k: (ex && ey ? 0 : 1e9) + (hash(`${fest}${x},${y}`) % 1e6) });
        }
        edge.sort((a, b) => a.k - b.k);
        const got = [];   // spread out: not next to another one in the room
        for (const k of ks) for (const p of edge) {
          if (got.some((q) => Math.abs(q.x - p.x) < 3 && Math.abs(q.y - p.y) < 3)) continue;
          const o = put(item(k), p.x, p.y, z);
          if (o) { o.fest = fest; got.push(o); break; }
        }
      }
    }
    world.rebuildBlock();
    world.finish();
  }

  function starPath(c, x, y, r) {
    c.beginPath();
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, q = i % 2 ? r * 0.45 : r; c.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); }
    c.closePath();
  }
  function drawXmasTree(c, o, dark) {
    const x = o.x + 0.5, y = o.y + 0.5;
    floorEllipse(c, x + 0.06, y + 0.06, 0.42, 'rgba(30,40,20,.2)', 0.003, 0.9);
    cyl(c, x, y, 0, 0.2, 0.26, '#b3392b', '#c94c3a');
    cyl(c, x, y, 0.26, 0.05, 0.12, '#5b3b22', '#6b4a2f', null);
    const [bx, by] = P(x, y, 0.36), [, ty] = P(x, y, 2.8), H = by - ty;
    ['#2f7d47', '#286f3e', '#215f35'].forEach((col, k) => {
      const top = ty + H * k * 0.26, bot = ty + H * (0.42 + k * 0.29), wd = 9 + k * 6.5, mid = (top + bot) / 2;
      c.fillStyle = col;
      c.beginPath(); c.moveTo(bx, top); c.quadraticCurveTo(bx + wd * 0.45, mid, bx + wd, bot); c.quadraticCurveTo(bx, bot + 5, bx - wd, bot); c.quadraticCurveTo(bx - wd * 0.45, mid, bx, top);
      c.fill(); c.strokeStyle = 'rgba(16,46,26,.55)'; c.lineWidth = 0.8; c.stroke();
      c.fillStyle = 'rgba(255,255,255,.1)';
      c.beginPath(); c.moveTo(bx, top + 2); c.quadraticCurveTo(bx - wd * 0.3, mid, bx - wd * 0.75, bot - 1); c.lineTo(bx - wd * 0.4, bot + 1); c.quadraticCurveTo(bx - wd * 0.12, mid, bx, top + 2); c.fill();
    });
    c.strokeStyle = '#f2cd6e'; c.lineWidth = 1.1;
    for (let k = 0; k < 3; k++) { const yy = ty + H * (0.3 + k * 0.27), wd = 6 + k * 6; c.beginPath(); c.moveTo(bx - wd, yy - 3); c.quadraticCurveTo(bx, yy + 4, bx + wd, yy - 4); c.stroke(); }
    const rnd = seeded(`${o.x},${o.y},xmas`);
    const cols = dark > 0.3 ? ['#ff5a6a', '#ffe08a', '#8ad0ff', '#ffffff'] : ['#e63946', '#ffc845', '#3d8bfd', '#f4f1de'];
    for (let k = 0; k < 14; k++) {
      const f = 0.18 + rnd() * 0.78, half = 3 + f * 17;
      c.fillStyle = cols[k % 4]; c.beginPath(); c.arc(bx + (rnd() * 2 - 1) * half * 0.85, ty + H * f, 1.9, 0, Math.PI * 2); c.fill();
    }
    starPath(c, bx, ty - 2, 5.5); c.fillStyle = '#ffd34d'; c.fill(); c.strokeStyle = '#b8860b'; c.lineWidth = 0.8; c.stroke();
  }
  function drawGifts(c, o) {
    floorShadow(c, o.x + 0.12, o.y + 0.15, 0.76, 0.7, 0.1);
    for (const [dx, dy, w, d, h, col, rib] of [[0.14, 0.16, 0.38, 0.36, 0.36, '#d6334a', '#ffd166'], [0.55, 0.22, 0.3, 0.3, 0.26, '#2a9d8f', '#ffffff'], [0.3, 0.56, 0.34, 0.3, 0.2, '#f2c14e', '#d6334a']]) {
      const x = o.x + dx, y = o.y + dy, m = 0.035;
      box(c, x, y, 0, w, d, h, { base: col });
      quad(c, [x + w / 2 - m, y + d, 0], [x + w / 2 + m, y + d, 0], [x + w / 2 + m, y + d, h], [x + w / 2 - m, y + d, h], rib, null);
      quad(c, [x + w, y + d / 2 - m, 0], [x + w, y + d / 2 + m, 0], [x + w, y + d / 2 + m, h], [x + w, y + d / 2 - m, h], shade(rib, -0.2), null);
      quad(c, [x + w / 2 - m, y, h], [x + w / 2 + m, y, h], [x + w / 2 + m, y + d, h], [x + w / 2 - m, y + d, h], rib, null);
      quad(c, [x, y + d / 2 - m, h], [x + w, y + d / 2 - m, h], [x + w, y + d / 2 + m, h], [x, y + d / 2 + m, h], rib, null);
      const [kx, ky] = P(x + w / 2, y + d / 2, h);
      c.fillStyle = rib; c.beginPath(); c.ellipse(kx - 3, ky - 2, 3.2, 2, -0.5, 0, Math.PI * 2); c.ellipse(kx + 3, ky - 2, 3.2, 2, 0.5, 0, Math.PI * 2); c.fill();
    }
  }
  function drawBalloons(c, o) {
    const x = o.x + 0.5, y = o.y + 0.5;
    floorEllipse(c, x + 0.05, y + 0.05, 0.16, 'rgba(30,20,10,.18)', 0.003, 0.9);
    cyl(c, x, y, 0, 0.1, 0.1, '#d9a441', '#f2cd6e');
    const [bx, by] = P(x, y, 0.1);
    const rnd = seeded(`${o.x},${o.y},balloons`);
    const pts = ['#ffc845', '#e8e8f0', '#ff5a7a', '#ffc845', '#5aa8ff', '#e8e8f0', '#ff8fc8'].map((col, k, a) => {
      const ang = (k / a.length) * Math.PI * 2 + rnd();
      return { col, x: bx + Math.cos(ang) * (7 + rnd() * 7), y: by - 66 - rnd() * 24 + Math.sin(ang) * 6 };
    }).sort((a, b) => a.y - b.y);
    c.strokeStyle = 'rgba(80,70,60,.55)'; c.lineWidth = 0.7;
    for (const p of pts) { c.beginPath(); c.moveTo(bx, by - 2); c.quadraticCurveTo(bx + (p.x - bx) * 0.2, (by + p.y) / 2, p.x, p.y + 9); c.stroke(); }
    for (const p of pts) {
      const g = c.createRadialGradient(p.x - 3, p.y - 4, 1, p.x, p.y, 10);
      g.addColorStop(0, shade(p.col, 0.55)); g.addColorStop(1, p.col);
      c.fillStyle = g; c.beginPath(); c.ellipse(p.x, p.y, 7.5, 9, 0, 0, Math.PI * 2); c.fill();
      c.strokeStyle = 'rgba(40,30,50,.3)'; c.lineWidth = 0.7; c.stroke();
      c.fillStyle = p.col; c.beginPath(); c.moveTo(p.x - 2, p.y + 10.5); c.lineTo(p.x + 2, p.y + 10.5); c.lineTo(p.x, p.y + 8.5); c.fill();
    }
  }
  function drawRedLantern(c, o, dark) {
    const x = o.x + 0.5, y = o.y + 0.5;
    floorEllipse(c, x + 0.05, y + 0.05, 0.2, 'rgba(30,20,10,.18)', 0.003, 0.9);
    box(c, x - 0.12, y - 0.12, 0, 0.24, 0.24, 0.06, { base: '#5a2a1e' });
    const [bx, by] = P(x, y, 0.06), [, ty] = P(x, y, 2.3);
    c.fillStyle = '#6b3423'; c.fillRect(bx - 1.5, ty, 3, by - ty); c.fillRect(bx - 17, ty, 34, 2.6);
    for (const dx of [-12, 12]) {
      const lx = bx + dx, ly = ty + 19;
      c.strokeStyle = '#3a1a12'; c.lineWidth = 0.8; c.beginPath(); c.moveTo(lx, ty + 2); c.lineTo(lx, ly - 9); c.stroke();
      const g = c.createRadialGradient(lx - 2, ly - 3, 1, lx, ly, 11);
      g.addColorStop(0, dark > 0.3 ? '#ffb07a' : '#ff6a55'); g.addColorStop(1, '#c4161c');
      c.fillStyle = g; c.beginPath(); c.ellipse(lx, ly, 8, 9.5, 0, 0, Math.PI * 2); c.fill();
      c.strokeStyle = 'rgba(120,10,10,.55)'; c.lineWidth = 0.7; c.beginPath(); c.ellipse(lx, ly, 4, 9.5, 0, 0, Math.PI * 2); c.stroke();
      c.fillStyle = '#d9a441'; c.fillRect(lx - 4, ly - 10.5, 8, 2); c.fillRect(lx - 4, ly + 8.5, 8, 2);
      c.strokeStyle = '#f2cd6e'; c.lineWidth = 0.9; c.beginPath(); for (let k = -2; k <= 2; k++) { c.moveTo(lx + k, ly + 10.5); c.lineTo(lx + k * 1.3, ly + 17); } c.stroke();
      c.fillStyle = '#ffd34d'; c.font = `700 7px ${TEXT}`; c.textAlign = 'center'; c.textBaseline = 'alphabetic'; c.fillText('福', lx, ly + 2.5); c.textAlign = 'left';
    }
  }
  function drawMandarin(c, o) {
    const x = o.x + 0.5, y = o.y + 0.5;
    floorShadow(c, o.x + 0.2, o.y + 0.2, 0.6, 0.6, 0.1);
    box(c, o.x + 0.2, o.y + 0.2, 0, 0.6, 0.6, 0.45, { base: '#a8231f', top: '#c22f28' });
    quad(c, [o.x + 0.26, o.y + 0.64, 0.451], [o.x + 0.46, o.y + 0.64, 0.451], [o.x + 0.46, o.y + 0.76, 0.451], [o.x + 0.26, o.y + 0.76, 0.451], '#e0262b', 'rgba(90,10,10,.4)');
    quad(c, [o.x + 0.26, o.y + 0.69, 0.452], [o.x + 0.46, o.y + 0.69, 0.452], [o.x + 0.46, o.y + 0.71, 0.452], [o.x + 0.26, o.y + 0.71, 0.452], '#f2cd6e', null);
    cyl(c, x + 0.05, y - 0.05, 0.45, 0.2, 0.06, '#d9a441', '#f2cd6e');
    const [cx, cy] = P(x + 0.05, y - 0.05, 0.53);
    for (const [dx, dy] of [[0, -10], [-3, -6], [3, -6], [0, -4], [-6, 0], [6, 0], [0, 3]]) {
      const g = c.createRadialGradient(cx + dx - 1.5, cy + dy - 1.5, 0.5, cx + dx, cy + dy, 4.6);
      g.addColorStop(0, '#ffb347'); g.addColorStop(1, '#e8730c');
      c.fillStyle = g; c.beginPath(); c.arc(cx + dx, cy + dy, 4.2, 0, Math.PI * 2); c.fill();
      c.strokeStyle = 'rgba(120,50,0,.35)'; c.lineWidth = 0.6; c.stroke();
    }
    c.fillStyle = '#3f8a3a'; c.beginPath(); c.ellipse(cx + 2.5, cy - 14, 2.8, 1.4, -0.5, 0, Math.PI * 2); c.fill();
  }
  function drawOong(c, o) {
    const x = o.x + 0.5, y = o.y + 0.5;
    floorEllipse(c, x + 0.06, y + 0.06, 0.36, 'rgba(30,20,10,.2)', 0.003, 0.9);
    if (o.v) {
      // a little table: a silver bowl of scented water and a jasmine garland, for pouring on elders' hands
      box(c, o.x + 0.22, o.y + 0.22, 0, 0.56, 0.56, 0.5, { base: '#7a5236', top: '#8e6342' });
      cyl(c, x - 0.04, y - 0.04, 0.5, 0.15, 0.08, '#c9ced6', '#7ec8e6');
      const [gx, gy] = P(x + 0.17, y + 0.14, 0.52);
      for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2; c.fillStyle = k % 4 ? '#fbfbf2' : '#e8a33d'; c.beginPath(); c.arc(gx + Math.cos(a) * 5, gy + Math.sin(a) * 2.6, 1.6, 0, Math.PI * 2); c.fill(); }
      c.fillStyle = '#d6334a'; c.beginPath(); c.arc(gx, gy + 3.8, 1.8, 0, Math.PI * 2); c.fill();
      return;
    }
    // a glazed water jar, petals floating, a silver bowl on top
    const [bx, by] = P(x, y, 0), [, my] = P(x, y, 0.42), [, ty] = P(x, y, 0.9);
    const g = c.createLinearGradient(bx - 18, 0, bx + 18, 0);
    g.addColorStop(0, '#8a5a34'); g.addColorStop(0.45, '#6a3f22'); g.addColorStop(1, '#3f2414');
    c.fillStyle = g;
    c.beginPath(); c.moveTo(bx - 10, by); c.bezierCurveTo(bx - 21, by - 6, bx - 21, my, bx - 13, ty + 2); c.lineTo(bx + 13, ty + 2); c.bezierCurveTo(bx + 21, my, bx + 21, by - 6, bx + 10, by); c.closePath(); c.fill();
    c.strokeStyle = LINE; c.lineWidth = 1; c.stroke();
    c.strokeStyle = 'rgba(217,164,65,.7)'; c.lineWidth = 1.2; c.beginPath(); c.ellipse(bx, my - 2, 18, 4, 0, 0, Math.PI); c.stroke();
    c.fillStyle = 'rgba(255,255,255,.18)'; c.beginPath(); c.ellipse(bx - 9, my - 4, 3, 7, 0.2, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#4a2a18'; c.beginPath(); c.ellipse(bx, ty + 2, 13, 5, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#6fc3e8'; c.beginPath(); c.ellipse(bx, ty + 2.5, 11, 4, 0, 0, Math.PI * 2); c.fill();
    for (const [dx, dy, col] of [[-5, 1, '#ff8fc8'], [4, 3, '#ffffff'], [6, 0, '#ffd166'], [-1, 4, '#ff8fc8']]) { c.fillStyle = col; c.beginPath(); c.ellipse(bx + dx, ty + 2 + dy * 0.5, 1.8, 1, 0, 0, Math.PI * 2); c.fill(); }
    c.fillStyle = '#d5dae1'; c.beginPath(); c.ellipse(bx + 2, ty + 0.5, 5.5, 2.2, 0, 0, Math.PI * 2); c.fill(); c.strokeStyle = '#9aa1ab'; c.lineWidth = 0.7; c.stroke();
  }
  function drawPumpkin(c, o, dark) {
    const list = (o.v ? [[0.32, 0.36, 0.72], [0.68, 0.56, 0.62], [0.4, 0.72, 0.5]] : [[0.48, 0.45, 1.15], [0.8, 0.76, 0.58]]).sort((a, b) => a[0] + a[1] - b[0] - b[1]);
    for (const [px, py, s] of list) {
      const [cx, cy0] = P(o.x + px, o.y + py, 0);
      const rx = 11 * s, ry = 8.5 * s, cy = cy0 - ry + 1;
      c.fillStyle = 'rgba(40,20,0,.18)'; c.beginPath(); c.ellipse(cx, cy0 + 1, rx * 1.05, rx * 0.4, 0, 0, Math.PI * 2); c.fill();
      for (const [k, col] of [[-0.62, '#d9620f'], [0.62, '#c4550b'], [-0.3, '#f07d18'], [0.3, '#e46f12'], [0, '#f58a22']]) {
        c.fillStyle = col; c.beginPath(); c.ellipse(cx + k * rx * 0.62, cy, rx * 0.5, ry, 0, 0, Math.PI * 2); c.fill();
      }
      c.strokeStyle = 'rgba(110,40,0,.4)'; c.lineWidth = 0.7; c.beginPath(); c.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); c.stroke();
      c.fillStyle = '#5b4a22'; c.beginPath(); c.moveTo(cx - 1.4, cy - ry + 1); c.quadraticCurveTo(cx, cy - ry - 5 * s, cx + 2.6, cy - ry - 4.5 * s); c.lineTo(cx + 1.6, cy - ry + 1); c.fill();
      if (s >= 0.7) {
        c.fillStyle = dark > 0.3 ? '#ffd34d' : '#3a1e0a';
        for (const sx of [-1, 1]) { c.beginPath(); c.moveTo(cx + sx * rx * 0.45, cy - ry * 0.05); c.lineTo(cx + sx * rx * 0.2, cy - ry * 0.05); c.lineTo(cx + sx * rx * 0.32, cy - ry * 0.42); c.fill(); }
        c.beginPath(); c.moveTo(cx - rx * 0.5, cy + ry * 0.2);
        for (let k = 0; k <= 6; k++) c.lineTo(cx - rx * 0.5 + (k * rx) / 6, cy + ry * (k % 2 ? 0.38 : 0.26));
        c.quadraticCurveTo(cx, cy + ry * 0.75, cx - rx * 0.5, cy + ry * 0.2); c.fill();
      }
    }
  }
  function drawKrathong(c, o, dark) {
    const x = o.x + 0.5, y = o.y + 0.5, s = o.v ? 0.72 : 1;
    floorEllipse(c, x + 0.06, y + 0.06, 0.44 * s, 'rgba(30,20,10,.2)', 0.003, 0.9);
    cyl(c, x, y, 0, 0.42 * s, 0.3 * s, '#b9b2a6', '#cfc8bb');
    floorEllipse(c, x, y, 0.35 * s, dark > 0.3 ? '#24506a' : '#3f8fb5', 0.3 * s + 0.002, 1);
    floorEllipse(c, x - 0.08, y - 0.06, 0.12 * s, 'rgba(255,255,255,.22)', 0.3 * s + 0.004, 1);
    const [kx, ky] = P(x, y, 0.3 * s + 0.02), R = 11 * s;
    const petals = Array.from({ length: 10 }, (_, i) => (i / 10) * Math.PI * 2);
    const petal = (a) => {
      c.fillStyle = Math.sin(a) < 0 ? '#4f8a32' : '#5fa03c';
      c.beginPath(); c.moveTo(kx + Math.cos(a - 0.3) * R * 0.62, ky + Math.sin(a - 0.3) * R * 0.3);
      c.lineTo(kx + Math.cos(a) * R * 1.02, ky + Math.sin(a) * R * 0.5 - 5 * s); c.lineTo(kx + Math.cos(a + 0.3) * R * 0.62, ky + Math.sin(a + 0.3) * R * 0.3); c.fill();
      c.strokeStyle = 'rgba(30,60,20,.4)'; c.lineWidth = 0.6; c.stroke();
    };
    petals.filter((a) => Math.sin(a) < 0).forEach(petal);
    c.fillStyle = '#5c9a3c'; c.beginPath(); c.ellipse(kx, ky, R * 0.7, R * 0.34, 0, 0, Math.PI * 2); c.fill();
    for (const [dx, dy] of [[-4, -1], [4, -1], [0, -3], [-2, 1], [2, 1]]) { c.fillStyle = '#f5a524'; c.beginPath(); c.arc(kx + dx * s, ky + dy * s - 2, 2.4 * s, 0, Math.PI * 2); c.fill(); }
    petals.filter((a) => Math.sin(a) >= 0).forEach(petal);
    c.fillStyle = '#f4efe2'; c.fillRect(kx - 1.4 * s, ky - 13 * s, 2.8 * s, 9 * s);
    c.fillStyle = dark > 0.3 ? '#fff2b0' : '#ffc845';
    c.beginPath(); c.moveTo(kx, ky - 19 * s); c.quadraticCurveTo(kx + 2.4 * s, ky - 14.5 * s, kx, ky - 13 * s); c.quadraticCurveTo(kx - 2.4 * s, ky - 14.5 * s, kx, ky - 19 * s); c.fill();
    c.strokeStyle = '#8a5a34'; c.lineWidth = 0.7;
    for (const dx of [-3.5, 3.5, 5.5]) { c.beginPath(); c.moveTo(kx + dx * s, ky - 3 * s); c.lineTo(kx + dx * 1.2 * s, ky - 15 * s); c.stroke(); c.fillStyle = '#e63946'; c.fillRect(kx + dx * 1.2 * s - 0.6, ky - 16 * s, 1.2, 1.6); }
  }

  const SHRINES = ['temple', 'tholos', 'temple', 'ruin', 'tholos', 'temple'];
  function makeSkyline(W, H) {
    const mk = (len, seed, olympus) => {
      const rnd = seeded(seed);
      const peaks = [];
      for (let u = -1.5; u < len + 1; ) { const w = 2 + rnd() * 2.6; peaks.push({ u, w, h: 0.7 + rnd() * 0.8, seed: `${seed}p${peaks.length}` }); u += w * (0.4 + rnd() * 0.3); }
      if (olympus) peaks.push({ u: len * olympus - 2.4, w: 4.8, h: 1.95, seed: `${seed}olympus`, crown: true });
      const isles = [];
      for (let u = 0.8 + rnd() * 1.5; u < len - 1; ) {
        const w = 0.6 + rnd() * 0.55;
        isles.push({ u, w, z: 0.45 + rnd() * 0.6, kind: SHRINES[isles.length % SHRINES.length], cols: 4 + Math.floor(rnd() * 3), seed: `${seed}i${isles.length}` });
        u += w + 2.4 + rnd() * 3.2;
      }
      return { peaks, isles };
    };
    return { north: mk(W, 'north', 0.38), west: mk(H, 'west', 0) };
  }

  // Colours of the hour: warm at dusk, blue-violet at night; storms grey everything a little.
  const tintFor = (day) => (hex, k = 0.82) => mix(mix(hex, '#ffc6a0', day.dusk * 0.35), '#23265a', day.dark * k);
  function cloudTone(day, gloom = 0) {
    const t = (d, k, n) => mix(mix(mix(d, k, day.dusk), n, day.dark), mix('#6e7290', '#2a2c48', day.dark), gloom);
    return { sh: t('#c2c7e4', '#bf86a0', '#20234a'), base: t('#f2f0f8', '#ffcdb6', '#3a3f74'), hi: t('#ffffff', '#ffe8b4', '#717ab6') };
  }

  // A bank of cumulus along u at height z: shadowed undersides, sunlit tops. Works in any z-up space.
  function cloudBank(c, rnd, u0, u1, z, r, tone, gap = 0.9) {
    const pts = [];
    for (let u = u0 - r * rnd(); u < u1 + r; u += r * gap * (0.6 + rnd() * 0.6)) pts.push([u, z + (rnd() - 0.3) * r * 0.55, r * (0.7 + rnd() * 0.6)]);
    const discs = (col, du, dz, k) => {
      c.fillStyle = col; c.beginPath();
      for (const [u, zz, rr] of pts) { const x = u + du * rr, y = zz + dz * rr; c.moveTo(x + rr * k, y); c.arc(x, y, rr * k, 0, Math.PI * 2); }
      c.fill();
    };
    discs(tone.sh, 0, -0.2, 1);
    discs(tone.base, -0.06, 0.04, 0.9);
    discs(tone.hi, -0.2, 0.34, 0.55);
  }

  // A far mountain in an (u along, z up) space; haze fades it into the sky.
  function paintPeak(c, p, base, day, haze) {
    const tint = tintFor(day), rnd = seeded(p.seed);
    const rock = mix(tint('#7c84a8'), day.skyBot, haze), snow = mix(tint('#f7f5fc', 0.7), day.skyBot, haze * 0.6);
    const cu = p.u + p.w / 2, top = base + p.h, flat = p.crown ? p.w * 0.05 : 0;
    const ridge = [[p.u, base]];
    for (let i = 1; i < 7; i++) { const t = i / 7; ridge.push([p.u + (p.w / 2 - flat) * t, base + p.h * Math.pow(t, 1.4) * (0.92 + rnd() * 0.16)]); }
    ridge.push([cu - flat, top], [cu + flat, top]);
    for (let i = 6; i >= 1; i--) { const t = i / 7; ridge.push([p.u + p.w - (p.w / 2 - flat) * t, base + p.h * Math.pow(t, 1.5) * (0.9 + rnd() * 0.18)]); }
    ridge.push([p.u + p.w, base]);
    c.save();
    c.beginPath(); ridge.forEach(([u, z], i) => (i ? c.lineTo(u, z) : c.moveTo(u, z))); c.closePath();
    const g = c.createLinearGradient(0, base, 0, top); g.addColorStop(0, rock); g.addColorStop(1, shade(rock, 0.18));
    c.fillStyle = g; c.fill();
    c.clip();
    // snow cap with a ragged lower edge
    const line = top - p.h * (0.3 + rnd() * 0.08);
    c.fillStyle = snow; c.beginPath(); c.moveTo(p.u, top + 1);
    for (let u = p.u; u <= p.u + p.w + 0.001; u += p.w / 14) c.lineTo(u, line + (rnd() - 0.5) * p.h * 0.12 - Math.abs(u - cu) / p.w * p.h * 0.25);
    c.lineTo(p.u + p.w, top + 1); c.closePath(); c.fill();
    // the side away from the sun
    c.fillStyle = `rgba(24,26,70,${0.2 + day.dark * 0.1})`;
    c.beginPath(); c.moveTo(cu + flat, top + 0.01); c.lineTo(p.u + p.w, base); c.lineTo(cu + p.w * 0.06, base); c.closePath(); c.fill();
    c.restore();
    if (p.crown) {
      const gl = c.createRadialGradient(cu, top + p.w * 0.06, 0, cu, top + p.w * 0.06, p.w * 0.32);
      gl.addColorStop(0, `rgba(255,214,120,${0.3 + day.dark * 0.35})`); gl.addColorStop(1, 'rgba(255,214,120,0)');
      c.fillStyle = gl; c.fillRect(cu - p.w * 0.32, top - p.w * 0.26, p.w * 0.64, p.w * 0.64);
      paintTemple(c, 'temple', cu - p.w * 0.07, p.w * 0.14, top - p.w * 0.005, day, 6, rnd, true);
    }
  }

  // A small Greek temple standing on z, width w, in an (u along, z up) space.
  function paintTemple(c, kind, u, w, z, day, cols, rnd, golden) {
    const tint = tintFor(day);
    const stone = tint(golden ? '#f3dca0' : '#f1ebdf', 0.75), gold = tint('#e0ad48', 0.55);
    const R = (x, y, ww, hh, col) => { c.fillStyle = col; c.fillRect(x, y, ww, hh); };
    for (let i = 0; i < 3; i++) R(u + w * 0.03 * i, z + w * 0.03 * i, w * (1 - 0.06 * i), w * 0.03, shade(stone, -0.06 * (2 - i)));
    const z0 = z + w * 0.09, cw = w * 0.82, uc = u + w * 0.09;
    const ch = kind === 'tholos' ? w * 0.38 : w * 0.42;
    const lit = day.dark > 0.3;
    // the shadowy cella behind the columns, lit by braziers at night
    R(uc + w * 0.04, z0, cw - w * 0.08, ch, lit ? 'rgba(255,188,100,.85)' : shade(stone, -0.42));
    const cwid = (cw / cols) * 0.42;
    for (let i = 0; i < cols; i++) {
      const x = uc + (cw * (i + 0.5)) / cols - cwid / 2;
      const hh = kind === 'ruin' ? ch * (i % 3 === 1 ? 0.45 + rnd() * 0.3 : 0.75 + rnd() * 0.25) : ch;
      R(x, z0, cwid, hh, stone);
      R(x + cwid * 0.62, z0, cwid * 0.38, hh, 'rgba(30,30,70,.18)');
      R(x + cwid * 0.3, z0, cwid * 0.08, hh, 'rgba(30,30,70,.12)');
      R(x - cwid * 0.2, z0 + hh - w * 0.025, cwid * 1.4, w * 0.025, shade(stone, 0.08));
      R(x - cwid * 0.12, z0, cwid * 1.24, w * 0.02, shade(stone, -0.05));
    }
    const ze = z0 + ch;
    if (kind === 'ruin') {
      R(uc - w * 0.02, ze, cw * 0.55, w * 0.05, shade(stone, -0.04));                      // one surviving lintel
      R(uc + cw * 0.62, z + w * 0.09, w * 0.12, w * 0.07, shade(stone, -0.1));             // a fallen drum
      return;
    }
    R(uc - w * 0.03, ze, cw + w * 0.06, w * 0.065, stone);
    R(uc - w * 0.03, ze + w * 0.022, cw + w * 0.06, w * 0.014, gold);
    const zt = ze + w * 0.065;
    if (kind === 'tholos') {
      c.fillStyle = shade(stone, 0.04); c.beginPath(); c.ellipse(uc + cw / 2, zt, cw * 0.5, w * 0.24, 0, 0, Math.PI); c.closePath(); c.fill();
      c.fillStyle = 'rgba(30,30,70,.16)'; c.beginPath(); c.ellipse(uc + cw / 2, zt, cw * 0.5, w * 0.24, 0, 0, Math.PI / 2.4); c.lineTo(uc + cw / 2, zt); c.closePath(); c.fill();
      R(uc + cw / 2 - w * 0.012, zt + w * 0.23, w * 0.024, w * 0.08, gold);
      return;
    }
    c.fillStyle = stone; c.beginPath(); c.moveTo(uc - w * 0.05, zt); c.lineTo(uc + cw + w * 0.05, zt); c.lineTo(uc + cw / 2, zt + w * 0.17); c.closePath(); c.fill();
    c.fillStyle = shade(stone, -0.14); c.beginPath(); c.moveTo(uc + w * 0.05, zt + w * 0.02); c.lineTo(uc + cw - w * 0.05, zt + w * 0.02); c.lineTo(uc + cw / 2, zt + w * 0.13); c.closePath(); c.fill();
    for (const [x, y] of [[uc - w * 0.05, zt], [uc + cw + w * 0.05, zt], [uc + cw / 2, zt + w * 0.17]]) R(x - w * 0.018, y, w * 0.036, w * 0.036, gold);
  }

  // A floating isle of rock with a shrine on top and a skirt of cloud, in an (u along, z up) space.
  function paintIsle(c, s, base, day, tone) {
    const tint = tintFor(day), rnd = seeded(s.seed);
    const u = s.u, w = s.w, z0 = base + s.z;
    const rock = tint('#a3907c'), deep = shade(rock, -0.4);
    const pts = [[u - w * 0.1, z0], [u + w * 1.1, z0]];
    for (let i = 1; i < 6; i++) pts.push([u + w * 1.1 - (w * 0.55 * i) / 6 + (rnd() - 0.5) * w * 0.06, z0 - (w * 0.75 * i) / 6]);
    pts.push([u + w * 0.5 + (rnd() - 0.5) * w * 0.15, z0 - w * 0.85]);
    for (let i = 5; i >= 1; i--) pts.push([u - w * 0.1 + (w * 0.55 * i) / 6 + (rnd() - 0.5) * w * 0.06, z0 - (w * 0.7 * i) / 6]);
    const g = c.createLinearGradient(0, z0, 0, z0 - w * 0.85); g.addColorStop(0, rock); g.addColorStop(1, deep);
    c.fillStyle = g; c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); c.fill();
    c.fillStyle = tint('#8fbf6a'); c.fillRect(u - w * 0.1, z0 - w * 0.035, w * 1.2, w * 0.045);
    paintTemple(c, s.kind, u, w, z0, day, s.cols, rnd);
    cloudBank(c, rnd, u - w * 0.25, u + w * 1.2, z0 - w * 0.42, w * 0.16, tone, 1.1);
  }

  // office hours, Thai time: outside them the lights go off (unless switched) and everyone goes home
  const WORK_START = 9, WORK_END = 18;
  const BKK = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  function workHours(date = new Date()) {
    const time = BKK.format(date);
    const [h, m] = time.split(':').map(Number), t = h + m / 60;
    const next = t < WORK_START ? WORK_START - t : t < WORK_END ? WORK_END - t : 24 - t + WORK_START;   // hours to the next change
    return { time, off: t < WORK_START || t >= WORK_END, nextAt: date.getTime() + next * 3600000 };
  }
  // what still glows with the lights off: screens and machines, not lamps
  const LIT_WHEN_OFF = new Set(['fairy', 'monitor', 'tv', 'ci', 'rack', 'arcade', 'vending', 'aqua', 'holo', 'fest']);
  function dayState(date = new Date()) {
    const h = date.getHours() + date.getMinutes() / 60;
    let dark;
    if (h < 5) dark = 1; else if (h < 7) dark = 1 - (h - 5) / 2; else if (h < 17) dark = 0; else if (h < 19.5) dark = (h - 17) / 2.5; else dark = 1;
    const dusk = h >= 16.5 && h < 19.8 ? 1 - Math.abs(h - 18.2) / 1.6 : 0;
    const skyTop = mix(mix('#6aaeea', '#d9809a', clamp(dusk, 0, 1)), '#12143c', dark);
    const skyBot = mix(mix('#fbe9c8', '#ffcf8e', clamp(dusk, 0, 1)), '#352f6c', dark);
    return { h, dark, dusk: clamp(dusk, 0, 1), skyTop, skyBot, wx: autoWeather(date) };
  }
  // Weather over Olympus changes every three hours, the same for everyone on the same day.
  function autoWeather(date) {
    const r = hash(`${date.getFullYear()}-${date.getMonth()}-${date.getDate()}-${Math.floor(date.getHours() / 3)}`) % 100;
    return r < 58 ? 'clear' : r < 85 ? 'mist' : 'storm';
  }
  // A soft band of mist that tiles left to right, used as the drifting layers' background.
  function mistImage(tone) {
    const W = 1024, H = 220, cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const c = cv.getContext('2d'), rnd = seeded('mist');
    c.filter = 'blur(7px)';
    for (let i = 0; i < 46; i++) {
      const x = rnd() * W, y = H * (0.3 + rnd() * 0.45), rx = 40 + rnd() * 120, ry = 8 + rnd() * 22;
      c.fillStyle = rgba(rnd() < 0.4 ? tone.hi : tone.base, 0.18 + rnd() * 0.3);
      for (const dx of [-W, 0, W]) { c.beginPath(); c.ellipse(x + dx, y, rx, ry, 0, 0, Math.PI * 2); c.fill(); }
    }
    return cv.toDataURL();
  }

  /* ================= render items (static cache + dynamic dirty rects) ================= */

  const QUALITY = {
    // active = you move or the camera does, walk = only coworkers walk about, idle = nothing moves
    smooth: { dpr: 2, active: 60, walk: 60, idle: 30, fx: true, breath: true, night: 0.35 },
    balanced: { dpr: 1.5, active: 60, walk: 30, idle: 15, fx: true, breath: false, night: 0.25 },
    saver: { dpr: 1, active: 30, walk: 20, idle: 8, fx: false, breath: false, night: 0.2 },
  };
  // height (units) and horizontal padding (px) used for bounding boxes
  const OBJ_BOX = {
    speaker: [2.6, 24], desk: [1.45, 6], chair: [1.2, 18], plant: [2.45, 46], shelf: [2.05, 6], rack: [2.15, 6], cabinet: [1.3, 6],
    whiteboard: [1.65, 6], kanban: [1.65, 6], mtable: [1.05, 8], screen: [1.95, 8], tv: [1.5, 6], sofa: [1.0, 6],
    beanbag: [0.9, 28], lamp: [2.1, 12], counter: [1.6, 6], fridge: [2.1, 6], vending: [2.1, 6], cooler: [1.6, 6],
    lightpanel: [1.5, 10], hightable: [1.3, 8], stool: [0.8, 12], bigtree: [5.4, 130], bench: [0.9, 8], trash: [0.75, 8], arcade: [2.0, 6], sign: [2.4, 14], pendant: [3.35, 16],
    bossdesk: [1.5, 8], costboard: [2.05, 8], aiboard: [2.15, 8], citower: [2.45, 12], wallcal: [1.85, 6],
    cafebar: [1.5, 6], menuboard: [1.4, 6], bistro: [0.8, 12], cafestool: [0.55, 12], pooltable: [0.95, 8], cuerack: [1.9, 6],
    aquarium: [1.65, 6], pond: [0.35, 14], stairs: [1.0, 8], lantern: [0.9, 12], recliner: [0.95, 6], lowtable: [0.55, 12],
    hologlobe: [4.1, 22], homewall: [3.0, 14], vshop: [3.4, 20], elevator: [2.8, 8], vcompany: [6.2, 20], vportico: [4.35, 16], cypress: [3.1, 18], olive: [2.2, 42], atree: [5.6, 80], pod: [4.0, 30], gtube: [3.0, 6], bougain: [1.1, 30],
    vpot: [0.9, 16], vlamp: [2.5, 12], vhouse: [3.6, 34], vfountain: [1.6, 20], vparasol: [2.2, 40], vmail: [1.3, 16], vkitchen: [2.0, 8],
    newsboard: [2.25, 14], tholosfloor: [0.05, 4], rug: [0.05, 4],
    xmastree: [3.0, 30], gifts: [0.75, 14], balloons: [3.2, 28], redlantern: [2.6, 22], mandarin: [0.95, 14], oong: [1.0, 16], pumpkin: [0.85, 16], krathong: [0.95, 18],
    vbed: [1.1, 8], vnight: [1.1, 12], vplant: [1.3, 20], hometv: [1.7, 8], column: [3.45, 14], colossus: [5.7, 12], altar: [1.9, 10], statue: [2.15, 22], amphora: [1.45, 14], brazier: [1.35, 18],
  };
  const UNFOCUSED_FPS = 8, UNFOCUSED_IDLE_FPS = 3;   // frame rates while another window has the focus
  const DYN_TYPES = new Set(['speaker', 'pond', 'newsboard', 'lightpanel', 'vfountain', 'vmail', 'hometv', 'aquarium', 'rack', 'arcade', 'printer', 'screen', 'tv', 'kanban', 'mtable', 'bossdesk', 'costboard', 'citower', 'wallcal', 'hologlobe']);

  // long or deep objects people walk round are drawn a tile column at a time, so depth order stays right
  const SLICED = new Set(['counter', 'cafebar', 'sofa', 'vshop', 'mtable', 'pooltable', 'vcompany', 'vportico', 'vhouse', 'vfountain', 'vkitchen', 'vbed']);
  function bboxOf(pts, padX = 4, padY = 4) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of pts) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
    return { x: x0 - padX, y: y0 - padY, w: x1 - x0 + padX * 2, h: y1 - y0 + padY * 2 };
  }
  const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const sameRect = (a, b) => a && b && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
  function hull(pts) {
    const a = pts.slice().sort((p, q) => p[0] - q[0] || p[1] - q[1]);
    const cross = (o, p, q) => (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0]);
    const lo = [], hi = [];
    for (const p of a) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
    for (const p of a.reverse()) { while (hi.length >= 2 && cross(hi[hi.length - 2], hi[hi.length - 1], p) <= 0) hi.pop(); hi.push(p); }
    return lo.slice(0, -1).concat(hi.slice(0, -1));
  }
  // Long objects that people sit around are drawn one tile-column at a time so depth order stays right.
  function sliceItems(o, key, ctxDraw) {
    const H = (OBJ_BOX[o.type] || [1.2])[0];
    const out = [];
    for (let i = 0; i < o.w; i++) {
      const x0 = o.x + i, x1 = x0 + 1;
      const pts = [];
      for (const x of [x0, x1]) for (const y of [o.y, o.y + o.d]) for (const z of [0, H]) pts.push(P(x, y, z));
      const shape = hull(pts);
      out.push({
        key: key(x0, o.y + o.d - 1, 2), rect: bboxOf(pts, 2, 2),
        draw: (c, ctx) => { c.save(); c.beginPath(); shape.forEach(([x, y], j) => (j ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); c.clip(); ctxDraw(c, ctx); c.restore(); },
      });
    }
    return out;
  }

  function objRect(o) {
    const [h, pad] = OBJ_BOX[o.type] || [1.6, 8];
    if (o.type === 'sign') return bboxOf([P(o.dx, o.line, h), P(o.dx + o.dw, o.line, h), P(o.dx, o.line, 0), P(o.dx + o.dw, o.line, 0)], pad, 8);
    const x0 = o.cx != null ? o.cx - 0.5 : o.x, y0 = o.cy != null ? o.cy - 0.5 : o.y;
    const w = o.cx != null ? 1 : o.w, d = o.cx != null ? 1 : o.d;
    return bboxOf([P(x0, y0, h), P(x0 + w, y0, h), P(x0, y0 + d, h), P(x0 + w, y0 + d, 0), P(x0, y0 + d, 0), P(x0 + w, y0, 0)], pad, 8);
  }

  function buildItems(world) {
    const W = world.W;
    const key = (x, y, sub) => ((x + y) * (W + 1) + x) * 10 + sub;
    const statics = [], dyns = [];
    // what stands on a raised or sunken floor is drawn shifted up or down by its level (the rect moves with it)
    const tel = (x, y) => { const r = world.tiles[y], t = r && r[x]; return (t && t.el) || 0; };
    const lift = (it, el) => {
      if (!el) return it;
      const draw = it.draw;
      return { ...it, el, rect: { ...it.rect, y: it.rect.y - el * ZU }, draw: (c, ctx) => { c.save(); c.translate(0, -el * ZU); draw(c, ctx); c.restore(); } };
    };
    for (let y = 0; y < world.H; y++) for (let x = 0; x < W; x++) {
      for (const [dir, sub] of [['N', 0], ['W', 1]]) {
        if (!world.edges.has(`${x},${y},${dir}`)) continue;
        const style = world.edgeStyle && world.edgeStyle.get(`${x},${y},${dir}`);
        if (style === 'back') continue;   // the house's back walls are drawn with the ground
        const b = dir === 'N' ? [x + 1, y] : [x, y + 1];
        if (style === 'low') { statics.push({ key: key(x, y, sub), rect: bboxOf([P(x, y, 0), P(...b, 0), P(x, y, 0.7), P(...b, 0.7)], 10, 10), geo: { wall: [x, y, ...b, 0, 0.7] }, draw: (c) => drawLowWall(c, x, y, dir) }); continue; }
        const ge = Math.max(tel(x, y), dir === 'N' ? tel(x, y - 1) : tel(x - 1, y));   // a partition stands on the higher side
        statics.push(lift({ key: key(x, y, sub), rect: bboxOf([P(x, y, 0), P(...b, 0), P(x, y, GLASS_H), P(...b, GLASS_H)], 10, 10), geo: { wall: [x, y, ...b, 0, GLASS_H] }, draw: (c) => drawGlass(c, x, y, dir, world) }, ge));
      }
      const objs = world.byTile.get(`${x},${y}`) || [];
      const oe = tel(x, y);
      const statics0 = statics.length, dyns0 = dyns.length;
      objs.forEach((o, i) => {
        if (o.flat) return;
        const k = key(x, y, o.keySub != null ? o.keySub : 2 + i * 0.01);
        if (SLICED.has(o.type)) {
          for (const sl of sliceItems(o, key, (c, ctx) => drawObject(c, o, ctx))) {
            sl.o = o; sl.sliced = true;
            if (o.type === 'mtable' || DYN_TYPES.has(o.type)) dyns.push({ ...sl, state: (ctx) => objState(o, ctx) }); else statics.push(sl);
          }
          return;
        }
        const item = { key: k, rect: objRect(o), o, draw: (c, ctx) => drawObject(c, o, ctx) };
        if (DYN_TYPES.has(o.type)) { item.state = (ctx) => objState(o, ctx); dyns.push(item); } else statics.push(item);
        if (o.type === 'bigtree') {
          const [cx, cy] = P(o.x + 1, o.y + 1, 3.15);
          dyns.push({ key: k + 0.006, rect: { x: cx - 108, y: cy - 78, w: 216, h: 190 }, o, draw: (c, ctx) => { if (treeLit(ctx.office)) drawFairyLights(c, o, ctx.t); }, state: (ctx) => (treeLit(ctx.office) ? 'on' + Math.floor(ctx.t * 4) : 'off') });
        }
        if (o.type === 'desk') {
          const pts = [P(o.x + 0.15, o.y + 0.3, 1.55), P(o.x + 1.85, o.y + 0.3, 1.55), P(o.x + 0.15, o.y + 0.48, 0.78), P(o.x + 1.85, o.y + 0.48, 0.78), P(o.x + 0.55, o.y + 0.9, 0.76), P(o.x + 1.8, o.y + 0.9, 0.76)];
          const away = (ctx) => { const ch = ctx.office.chars.get(o.owner); return !!ch && !!ch.carriesLaptop && ch.carriesLaptop(); };
          dyns.push({ key: k + 0.005, rect: bboxOf(pts, 3, 3), o, draw: (c, ctx) => drawDeskScreens(c, o, ctx.office.agents.get(o.owner), ctx.t, away(ctx)), state: (ctx) => screenState(ctx.office.agents.get(o.owner), ctx.t) + (away(ctx) ? 'A' : '') });
        }
      });
      // a sign over a door between two levels sits on the higher one
      const se = objs.some((o) => o.type === 'sign') ? Math.max(oe, tel(x, y - 1)) : oe;
      if (se) { for (let i = statics0; i < statics.length; i++) statics[i] = lift(statics[i], se); for (let i = dyns0; i < dyns.length; i++) dyns[i] = lift(dyns[i], se); }
    }
    for (const z of world.zones || []) if (z.th) tholosItems(z, key, statics);
    if (world.halo) {   // the LED halo hanging over the atrium, drawn after everything under it
      const { x: hx, y: hy, r } = world.halo, hz = world.top - 1.3, [cx, cy] = P(hx, hy, hz);
      statics.push({ key: key(Math.min(W - 1, Math.ceil(hx + r)), Math.min(world.H - 1, Math.ceil(hy + r)), 9), rect: { x: cx - r * HX * 1.5 - 12, y: cy - r * HY * 1.5 - (world.top - hz) * ZU - 14, w: r * HX * 3 + 24, h: r * HY * 3 + (world.top - hz) * ZU + 28 }, geo: { flat: hz }, draw: (c) => drawHalo(c, hx, hy, hz, r, world.top) });
    }
    if (world.ring) ringItems(world, key, statics, lift);
    if (world.garden) gardenItems(world, key, statics);
    statics.sort((a, b) => a.key - b.key);
    world.statics = statics;
    world.dyns = dyns;
    world.keyOf = key;
  }

  // the news room's round wall: glass and its marble beam drawn a short segment at a time, and a ring of columns, each ordered by
  // the tile under it like the straight glass, so the front of the circle covers people inside and nothing covers people outside
  const TH_SEGS = 48;
  function tholosItems(z, key, statics) {
    const { cx, cy, r, H, door } = z.th;
    const at = (i) => { const a = (i / TH_SEGS) * Math.PI * 2; return [cx + r * Math.cos(a), cy + r * Math.sin(a), (a * 180) / Math.PI]; };
    const off = (deg) => Math.abs(((deg - door + 540) % 360) - 180);
    for (let i = 0; i < TH_SEGS; i++) {
      const a = at(i), b = at(i + 1), m = at(i + 0.5);
      const gap = off(m[2]) < 22;
      statics.push({ key: key(Math.floor(m[0]), Math.floor(m[1]), 1.5), rect: bboxOf([P(a[0], a[1], 0), P(b[0], b[1], 0), P(a[0], a[1], H + 0.1), P(b[0], b[1], H + 0.1)], 8, 8), geo: { wall: [a[0], a[1], b[0], b[1], 0, H + 0.1] }, draw: (c) => drawTholosSeg(c, a, b, H, gap) });
    }
    const cols = [];
    for (let i = 0; i < TH_SEGS; i += 3) { const p = at(i); if (off(p[2]) > 30) cols.push(p); }
    for (const sgn of [-1, 1]) { const a = ((door + sgn * 24) * Math.PI) / 180; cols.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
    for (const [x, y] of cols) statics.push({ key: key(Math.floor(x), Math.floor(y), 1.7), rect: bboxOf([P(x - 0.3, y - 0.3, 0), P(x + 0.3, y + 0.3, 0), P(x - 0.3, y + 0.3, H + 0.3), P(x + 0.3, y - 0.3, H + 0.3)], 8, 8), draw: (c) => drawColumn(c, x, y, 0, H + 0.08, 0.12) });
    const da = (door * Math.PI) / 180, sx = cx + r * Math.cos(da), sy = cy + r * Math.sin(da);
    statics.push({ key: key(Math.floor(sx), Math.min(Math.floor(sy), z.y + z.d - 1), 1.8), rect: bboxOf([P(sx, sy, H + 0.1), P(sx, sy, H + 0.75)], 50, 14), draw: (c) => drawTholosSign(c, sx, sy, H, z.name) });
  }
  function drawTholosSeg(c, a, b, H, gap) {
    if (!gap) {
      quad(c, [a[0], a[1], 0], [b[0], b[1], 0], [b[0], b[1], H], [a[0], a[1], H], 'rgba(178,214,238,.2)', null);
      quad(c, [a[0], a[1], 0], [b[0], b[1], 0], [b[0], b[1], 0.1], [a[0], a[1], 0.1], '#e3dbcc', null);
      const m = (t, z) => P(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, z);
      poly(c, [m(0.2, 0.15), m(0.45, 0.15), m(0.8, H - 0.22), m(0.55, H - 0.22)], 'rgba(255,255,255,.14)', null);
    }
    quad(c, [a[0], a[1], H - 0.16], [b[0], b[1], H - 0.16], [b[0], b[1], H], [a[0], a[1], H], '#efe9dc', null);
    const [x0, y0] = P(a[0], a[1], H - 0.05), [x1, y1] = P(b[0], b[1], H - 0.05);
    c.strokeStyle = GOLD; c.lineWidth = 1.1; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
  }
  // the room's name on the beam over the door, facing the camera
  function drawTholosSign(c, x, y, H, text) {
    const [px, py] = P(x, y, H + 0.42);
    c.font = `500 12px ${DISPLAY}`;
    const w = c.measureText(text).width + 18;
    rr(c, px - w / 2, py - 10, w, 20, 4); c.fillStyle = '#16233f'; c.fill(); c.strokeStyle = GOLD; c.lineWidth = 1; c.stroke();
    c.fillStyle = '#ffc845'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, px, py + 0.5); c.textAlign = 'left'; c.textBaseline = 'alphabetic';
  }
  // marble inside the circle: a gold ring, quiet rings and a gold compass star in the middle
  function drawTholosFloor(c, o) {
    const { cx, cy, r } = o.th;
    const ring = (rad, z = 0.002) => { const pts = []; for (let i = 0; i < 72; i++) { const a = (i / 72) * Math.PI * 2; pts.push(P(cx + rad * Math.cos(a), cy + rad * Math.sin(a), z)); } return pts; };
    const path = (pts) => { c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); };
    path(ring(r + 0.12)); c.fillStyle = '#e3dccd'; c.fill();
    path(ring(r - 0.04)); c.fillStyle = '#f3f0e9'; c.fill();
    c.strokeStyle = '#d6b25e'; c.lineWidth = 3.5; path(ring(r * 0.86)); c.stroke();
    c.lineWidth = 1; c.setLineDash([6, 4]); path(ring(r * 0.8)); c.stroke(); c.setLineDash([]);
    c.strokeStyle = '#ddd7cb'; c.lineWidth = 1.4; path(ring(r * 0.56)); c.stroke(); path(ring(r * 0.32)); c.stroke();
    const star = [];
    for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2, rad = i % 2 ? 0.14 : i % 4 === 0 ? 0.6 : 0.36; star.push(P(cx + rad * Math.cos(a), cy + rad * Math.sin(a), 0.003)); }
    path(star); c.fillStyle = '#d6b25e'; c.fill(); c.strokeStyle = 'rgba(120,90,30,.45)'; c.lineWidth = 0.8; c.stroke();
  }
  // the morning news board: a dark screen in a gold frame on marble legs; today's three headlines, a red count until you read them
  function drawNewsBoard(c, o, ctx) {
    const n = (ctx.office && ctx.office.news) || {};
    const y = o.y + 0.55, x0 = o.x + 0.06, w = o.w - 0.12;
    floorShadow(c, o.x + 0.1, o.y + 0.35, o.w - 0.2, 0.4);
    if (n.unseen) {
      const [gx, gy] = P(o.x + o.w / 2, y, 1.35);
      const g = c.createRadialGradient(gx, gy, 0, gx, gy, 78);
      g.addColorStop(0, `rgba(255,200,69,${!REDUCED && Math.floor(ctx.t * 2) % 2 ? 0.42 : 0.3})`); g.addColorStop(1, 'rgba(255,200,69,0)');
      c.fillStyle = g; c.fillRect(gx - 78, gy - 78, 156, 156);
    }
    for (const lx of [o.x + 0.28, o.x + o.w - 0.4]) box(c, lx, y - 0.06, 0, 0.12, 0.12, 0.62, MARBLE);
    const F = southFace(x0, y, 0.6, w, 1.5);
    faceRect(c, F, 0, 0, 1, 1, '#0d1526', GOLD);
    faceRect(c, F, 0.03, 0.8, 0.94, 0.17, '#16233f');
    const titles = (n.titles || []).slice(0, 3);
    const lines = [{ text: 'ข่าวเช้า', size: 26, color: '#ffc845', y: 30 }];
    titles.forEach((t, i) => lines.push({ text: clip(t, 24), size: 18, color: '#dfe6f3', y: 70 + i * 34, x: 40 }));
    if (!titles.length) lines.push({ text: n.loading ? 'AI กำลังหาข่าว…' : 'ยังไม่มีข่าววันนี้', size: 18, color: '#8d9bb8', y: 86, x: 24 });
    faceText(c, F, lines);
    titles.forEach((_, i) => faceRect(c, F, 0.05, 0.6 - i * 0.2, 0.035, 0.07, ['#6fb8ff', '#ffb05e', '#b991ff'][i]));
    if (n.unseen && titles.length) {
      const [bx, by] = F(0.96, 1);
      c.beginPath(); c.arc(bx, by, 9, 0, Math.PI * 2); c.fillStyle = '#ff5d5d'; c.fill();
      c.fillStyle = '#fff'; c.font = `600 11px ${DISPLAY}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(String(titles.length), bx, by + 0.5); c.textAlign = 'left'; c.textBaseline = 'alphabetic';
    }
  }

  // the Live Preview page on this person's first screen (Office.setDeskWeb)
  const deskWebOf = (a) => (a && Office.deskWeb && Office.deskWeb.id === a.id ? Office.deskWeb : null);
  function screenState(a, t) {
    const web = deskWebOf(a);
    return web ? 'web' + web.v + screenStateOwn(a, t) : screenStateOwn(a, t);
  }
  function screenStateOwn(a, t) {
    if (!a) return 'none';
    if (Office.taskCam?.id === a.id && Office.taskCam.monitor) return 'follow:' + Office.taskCam.monitor;
    if (a.meeting && !a.current) return 'meet';
    if (a.status === 'error') return 'err' + Math.floor(t * 2);
    if (a.status !== 'working' || !a.current) return 'idle' + Math.floor(t * 3);
    const rate = { run: 2, read: 2, plan: 1, think: 3, delegate: 3, talk: 3 }[a.activity] || 4;
    return a.activity + Math.floor(t * rate) + (liveDiff(a) ? a.lastChange.ts : '') + (a.activity === 'run' ? a.activityText || '' : '');
  }
  function objState(o, ctx) {
    const t = ctx.t, off = ctx.office;
    switch (o.type) {
      case 'rack': return Math.floor(t * 3);
      case 'arcade': return Math.floor(t * 6);
      case 'speaker': { const m = off.music; return m && m.on && m.playing ? (REDUCED ? 'P' : Math.floor(t * 10)) : 'off'; }
      case 'aquarium': return Math.floor(t * 6);
      case 'pond': return Math.floor(t * 6);
      case 'printer': return Math.floor(t * 4);
      case 'tv': return Math.floor(t * 4);
      case 'screen': {
        const ci = off.calInfo || {};
        const cal = ci.now ? `n${ci.now.id}` : ci.next ? `x${ci.next.id}${Math.floor((ci.next.start - Date.now()) / 60000)}` : '';
        return (off.meeting ? off.meeting.status + off.meeting.title + Math.floor(t * 2) : 'off') + cal;
      }
      case 'mtable': return off.meeting && off.meeting.status === 'live' ? 'L' : 'off';
      case 'vfountain': return REDUCED ? 0 : Math.floor(t * 6);
      case 'vmail': { const rv = off.review || {}; return (rv.review | 0) + (rv.blocked | 0) > 0 ? 1 : 0; }
      case 'hometv': return [...off.agents.values()].map((a) => a.id + a.status + (a.activity === 'ask' ? 'a' : '') + a.name).join() + '|' + ((off.review || {}).review | 0) + '|' + (REDUCED ? 0 : Math.floor(t * 4));
      case 'hologlobe': return `${off.codemapVer || 0}|${holoHot(off)}|${REDUCED ? 0 : Math.floor(t * 10)}`;   // it turns slowly all the time
      case 'kanban': return JSON.stringify(off.stats || {});
      case 'bossdesk': return `${(off.review || {}).review | 0}|${(off.review || {}).blocked | 0}`;
      case 'costboard': return (off.usageSig || '') + (off.limitsSig || '');
      case 'lightpanel': return off.lightsOff ? 'off' : 'on';
      case 'wallcal': { const ci = off.calInfo || {}; return new Date().toDateString() + (ci.now ? 'n' + ci.now.id : '') + (ci.next ? 'x' + ci.next.id : ''); }
      case 'citower': { const ci = off.ci || {}; return (ci.status || 'none') + (ci.status === 'running' ? Math.floor(t * 2) : ''); }
      case 'newsboard': { const n = off.news || {}; return `${n.sig || ''}|${n.loading ? 'L' : ''}|${n.unseen && !REDUCED ? Math.floor(t * 2) % 2 : 0}`; }
      default: return 0;
    }
  }

  /* ================= office controller ================= */

  const Office = {
    canvas: null, ctx: null, ui: null, uctx: null, dark: null, dctx: null, world: null,
    agents: new Map(), chars: new Map(), player: null, selected: null, hover: null,
    onSelect: null, onTalk: null, onNear: null, onFps: null, nearId: null, talkingTo: null, meeting: null, stats: {}, flags: {},
    decor: [], decorEdit: null, fest: null, festOverride: '',
    keys: {}, zoom: 1, cam: { x: 0, y: 0 }, camTarget: null, follow: false, scale: 1, dpr: 1, t: 0, sig: '', worldVer: 0,
    day: dayState(), particles: [], clickMarker: null, view: null, tx: 0, ty: 0, critters: [], progress: {},
    q: QUALITY.balanced, qName: 'balanced', cache: null, prev: new Map(), lastView: '', nightSig: '',
    lastFrameAt: 0, lastInput: 0, zoomChangedAt: 0, pending: false, timer: null, camMoving: false, dragging: false,
    fpsFrames: 0, fpsAt: 0, fps: 0, frameMs: 0,

    mount(canvas, opts = {}) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.onWorkHours = opts.onWorkHours;
      this.onOfficeFrame = opts.onOfficeFrame;
      Object.assign(this, { onSelect: opts.onSelect, onTalk: opts.onTalk, onNear: opts.onNear, onFps: opts.onFps, onObject: opts.onObject, onDiff: opts.onDiff, onDeskWeb: opts.onDeskWeb, onScene: opts.onScene });
      window.addEventListener('pagehide', () => this.posSave());
      this.updateWork();
      const layer = (blend) => {
        const cv = document.createElement('canvas');
        cv.style.cssText = `position:absolute;inset:0;width:100%;height:100%;pointer-events:none;${blend ? `mix-blend-mode:${blend};` : ''}`;
        return cv;
      };
      this.bg = layer();
      canvas.before(this.bg);
      this.bgSig = '';
      this.mountSky();
      this.dark = layer();
      this.ui = layer();
      canvas.after(this.dark);
      this.dark.after(this.ui);
      this.ui.classList.add('office-ui');   // name tags and bubbles (photo mode can hide them)
      // the film grade over the office (CSS only, see .grade in style.css): warm/cool tone, a sun leak, vignette, dust in the light
      this.grade = document.createElement('div');
      this.grade.className = 'grade';
      const rd = seeded('dust');
      let dust = '';
      for (let i = 0; i < 22; i++) dust += `<i style="left:${(rd() * 100).toFixed(1)}%;top:${(rd() * 90).toFixed(1)}%;--s:${(0.5 + rd()).toFixed(2)};animation-delay:-${(rd() * 30).toFixed(1)}s;animation-duration:${(18 + rd() * 16).toFixed(1)}s"></i>`;
      this.grade.innerHTML = `<div class="g-tone"></div><div class="g-leak"></div><div class="g-vig"></div><div class="g-dust">${dust}</div>`;
      this.dark.after(this.grade);
      this.uctx = this.ui.getContext('2d');
      this.mini = document.createElement('canvas');
      this.mini.className = 'minimap';
      this.mini.title = 'แผนที่ คลิกเพื่อเดินไป (M ซ่อน/แสดง)';
      canvas.parentElement.appendChild(this.mini);
      this.liftFx = document.createElement('div');
      this.liftFx.className = 'lift-fx';
      this.liftFx.innerHTML = '<i class="l"></i><i class="r"></i><b></b>';
      canvas.parentElement.appendChild(this.liftFx);
      this.mini.addEventListener('click', (e) => this.miniClick(e));
      this.dctx = this.dark.getContext('2d');
      this.setQuality(opts.quality || 'balanced');

      new ResizeObserver(() => { this.resize(); this.wake(); }).observe(canvas.parentElement);
      canvas.addEventListener('click', (e) => { this.wake(); if (this.suppressClick) { this.suppressClick = false; return; } this.handleClick(e); });
      // touch: one finger drags the view, two fingers pinch to zoom, a tap walks
      const touches = new Map();
      let gesture = null;
      canvas.addEventListener('pointerdown', (e) => {
        if (e.pointerType !== 'touch') return;
        touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (touches.size === 1) gesture = { kind: 'tap', sx: e.clientX, sy: e.clientY, cx: this.cam.x, cy: this.cam.y };
        if (touches.size === 2) { const [a, b] = [...touches.values()]; gesture = { kind: 'pinch', d: Math.hypot(a.x - b.x, a.y - b.y), z: this.zoom }; }
        this.wake();
      });
      canvas.addEventListener('pointermove', (e) => {
        if (e.pointerType !== 'touch' || !touches.has(e.pointerId) || !gesture) return;
        touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (gesture.kind === 'pinch' && touches.size >= 2) {
          const [a, b] = [...touches.values()];
          this.setZoom(gesture.z * (Math.hypot(a.x - b.x, a.y - b.y) / Math.max(1, gesture.d)));
          this.suppressClick = true;
        } else if (gesture.kind !== 'pinch') {
          const dx = e.clientX - gesture.sx, dy = e.clientY - gesture.sy;
          if (gesture.kind === 'tap' && Math.hypot(dx, dy) > 10) {
            gesture.kind = 'pan';
            if (this.zoom <= 1.01) this.setZoom(1.6);
            const v = this.viewCenter(); gesture.cx = v.x; gesture.cy = v.y;
          }
          if (gesture.kind === 'pan') {
            this.follow = false; this.camTarget = null; this.camGoal = null;
            this.cam.x = gesture.cx - (dx * this.dpr) / this.scale;
            this.cam.y = gesture.cy - (dy * this.dpr) / this.scale;
            this.suppressClick = true;
          }
        }
        this.wake();
      });
      const endTouch = (e) => { touches.delete(e.pointerId); if (!touches.size) { gesture = null; setTimeout(() => { this.suppressClick = false; }, 350); } };
      canvas.addEventListener('pointerup', endTouch);
      canvas.addEventListener('pointercancel', endTouch);
      canvas.addEventListener('mousemove', (e) => {
        if (this.decorEdit) { this.decorHover(e); return; }
        const id = this.hitTest(e);
        if (id !== this.hover) { this.hover = id; this.wake(); }
        canvas.style.cursor = id || this.deskWebAt(e) ? 'pointer' : 'default';
        this.updateHover(id ? null : e);
      });
      canvas.addEventListener('mouseleave', () => { this.hover = null; this.hoverTile = null; this.hoverPath = null; this.wake(); });
      canvas.addEventListener('wheel', (e) => { e.preventDefault(); this.setZoom(this.zoom * Math.pow(1.0016, -e.deltaY)); }, { passive: false });
      let drag = null;
      canvas.addEventListener('pointerdown', (e) => { if (this.v3 && this.v3.on && (e.button === 1 || e.altKey)) return; if (e.button === 2 || e.button === 1) { drag = { x: e.clientX, y: e.clientY, cx: this.cam.x, cy: this.cam.y }; this.dragging = true; e.preventDefault(); } });
      window.addEventListener('pointermove', (e) => {
        if (!drag) return;
        this.follow = false; this.camTarget = null;
        this.cam.x = drag.cx - ((e.clientX - drag.x) * this.dpr) / this.scale;
        this.cam.y = drag.cy - ((e.clientY - drag.y) * this.dpr) / this.scale;
        this.wake();
      });
      window.addEventListener('pointerup', () => { drag = null; this.dragging = false; });
      canvas.addEventListener('contextmenu', (e) => { e.preventDefault(); if (this.decorEdit) this.decorCancel(); });
      const KEY = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', KeyA: 'left', KeyD: 'right', KeyW: 'up', KeyS: 'down' };
      window.addEventListener('keydown', (e) => {
        if (isTyping(e) || document.querySelector('dialog[open]') || this.uiCover) return;
        if (this.decorEdit) {
          if (e.code === 'KeyR') { e.preventDefault(); this.decorRotate(); return; }
          if (e.code === 'Delete' || e.code === 'Backspace') { e.preventDefault(); this.decorDelete(); return; }
          if (!KEY[e.code] && e.key !== 'Shift') return;   // walking still works, nothing else (E, G, Tab, 1-9)
        }
        if (KEY[e.code]) { this.keys[KEY[e.code]] = true; e.preventDefault(); this.wake(); }
        if (e.key === 'Shift') this.keys.run = true;
        if ((e.code === 'KeyE' || e.code === 'Space' || e.code === 'Enter') && this.nearId) { e.preventDefault(); this.talk(this.nearId); }
        else if ((e.code === 'KeyE' || e.code === 'Space' || e.code === 'Enter') && this.seatNear()) { e.preventDefault(); this.sitAt(this.seatNear()); }
        else if ((e.code === 'KeyE' || e.code === 'Space' || e.code === 'Enter') && this.objectNear()) { e.preventDefault(); this.useObject(this.objectNear()); }
        else if ((e.code === 'KeyE' || e.code === 'Space') && this.petNear()) { e.preventDefault(); this.petCat(); }
        else if (e.code === 'KeyE' && this.cupTarget()) { e.preventDefault(); this.cupAction(); }
        if (e.code === 'KeyF' && this.nearId && this.onDiff) { e.preventDefault(); this.onDiff(this.nearId); }
        if (e.code === 'KeyG') {
          if (this.player && !this.player.holding && this.lapTarget()) { e.preventDefault(); this.lapAction(); }
          else if (this.cupTarget()) { e.preventDefault(); this.cupAction(); }
        }
        if (e.code === 'Tab') { e.preventDefault(); this.cycleAgent(e.shiftKey ? -1 : 1); }
        if (/^Digit[1-9]$/.test(e.code)) { const z = this.world && this.world.zones[Number(e.code.slice(5)) - 1]; if (z) this.walkToZone(z.id); }
        if (e.code === 'KeyM' && this.mini) { this.mini.hidden = !this.mini.hidden; }
      });
      window.addEventListener('keyup', (e) => { if (KEY[e.code]) this.keys[KEY[e.code]] = false; if (e.key === 'Shift') this.keys.run = false; });
      // another window has the focus: you may still glance at the office, but it need not move smoothly
      this.unfocused = !document.hasFocus();
      window.addEventListener('blur', () => { this.keys = {}; this.unfocused = true; });
      window.addEventListener('focus', () => { this.unfocused = false; this.wake(); });
      document.addEventListener('visibilitychange', () => { if (!document.hidden) { this.lastFrameAt = performance.now(); this.wake(); } });
      this.frameCb = () => {
        this.pending = false; this.timer = null;
        const now = performance.now();
        try {
          const dt = Math.min(0.15, (now - (this.lastFrameAt || now)) / 1000);
          this.lastFrameAt = now;
          this.t += dt;
          // one frame that throws used to end the loop for good: the office froze while the page around it still worked
          try { this.tick(dt); this.onOfficeFrame?.(); } catch (e) { this.fault(e, 'frame'); }
          this.frameMs = this.frameMs * 0.9 + (performance.now() - now) * 0.1;
          this.fpsFrames++;
          if (now - this.fpsAt >= 1000) {
            this.fps = Math.round((this.fpsFrames * 1000) / (now - this.fpsAt || 1000));
            this.fpsFrames = 0; this.fpsAt = now;
            if (this.onFps) this.onFps(this.fps, this.frameMs);
          }
        } finally { this.schedule(); }
      };
      this.schedule();
      // watchdog: the page is shown but no frame came for a while (a lost callback, a throw outside the guard): start again
      setInterval(() => {
        if (document.hidden || performance.now() - (this.lastFrameAt || 0) < 2500) return;
        if (this.timer) clearTimeout(this.timer);
        this.timer = null; this.pending = false;
        this.stalls = (this.stalls || 0) + 1;
        this.schedule();
      }, 2000);
    },

    /* ---------- frame scheduling: 60 fps while things move, slower when still ---------- */
    // 2 = you are doing something (input, camera, your character), 1 = only coworkers walk about, 0 = still.
    // Coworkers strolling around most of the day, so they get a lower rate than your own moves.
    activity() {
      const now = performance.now();
      if (this.dragging || this.voice || now - this.lastInput < 500 || now - this.zoomChangedAt < 350) return 2;
      if (this.camMoving || this.particles.some((p) => !p.amb)) return 2;
      if (this.morphUntil && performance.now() < this.morphUntil) return 2;   // people changing into robots or back
      if (this.smoothUntil && now < this.smoothUntil) return 2;               // smooth(ms): the app shows the office off (unlocking)
      if (this.v3 && this.v3.busy()) return 2;                                 // the 3D camera on its way, or the scene being built
      if (this.player && (this.player.mode === 'walk' || this.player.path.length)) return 2;
      for (const ch of this.chars.values()) if (ch.mode === 'walk' && !ch.away) return 1;
      return this.particles.some((p) => !p.petal) ? 1 : 0;
    },
    isActive() { return this.activity() > 0; },
    schedule() {
      if (this.pending || document.hidden || !this.frameCb) return;   // frameCb: wake() runs during setup too
      this.pending = true;
      const level = this.activity();
      let fps = level === 2 ? this.q.active : level === 1 ? this.q.walk : this.q.idle;
      if (this.unfocused) fps = Math.min(fps, level ? UNFOCUSED_FPS : UNFOCUSED_IDLE_FPS);
      const wait = 1000 / fps - (performance.now() - this.lastFrameAt);
      if (fps >= 55 || wait <= 6) requestAnimationFrame(this.frameCb); // 60 fps: let vsync pace it
      else this.timer = setTimeout(() => { this.timer = null; requestAnimationFrame(this.frameCb); }, wait - 4);
    },
    /* full frame rate for a while though nothing moves: unlocking fades the lock screen away over an office that sat still
       at the idle rate (15 fps balanced, 3 fps without focus) and the fade looked like the frame rate dropped (9 Dec 2026) */
    smooth(ms = 1500) {
      this.smoothUntil = Math.max(this.smoothUntil || 0, performance.now() + ms);
      this.unfocused = !document.hasFocus();
      this.wake();
    },
    // Something happened: switch to the active frame rate, but never above it.
    wake() {
      this.lastInput = performance.now();
      if (this.timer) { clearTimeout(this.timer); this.timer = null; this.pending = false; this.schedule(); }
      else if (!this.pending) this.schedule();   // the loop had stopped (hidden page, a failed frame): start it again
    },
    // a frame failed: give the canvases their state back (a throw between save() and restore() leaves a clip that
    // hides every later frame), redraw everything next time, and tell the app once per kind of error
    fault(e, where) {
      for (const c of [this.ctx, this.uctx, this.dctx]) {
        if (!c) continue;
        for (let i = 0; i < 64; i++) c.restore();
        c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
      }
      this.lastFrame = null;
      if (this.prev) this.prev.clear();
      this.report(e, where);
    },
    report(e, where) {
      this.faults = (this.faults || 0) + 1;
      const msg = String((e && e.message) || e), stack = String((e && e.stack) || ''), sig = where + msg + stack.split('\n')[1];
      const t = performance.now();
      if (this.faultSig === sig && t - this.faultAt < 60000) return;
      this.faultSig = sig; this.faultAt = t;
      console.error(`[office] ${where}:`, e);
      if (this.onError) try { this.onError({ where, msg, stack: stack.slice(0, 2000), faults: this.faults, scene: this.scene }); } catch { /* the app's problem */ }
    },
    setQuality(name) {
      this.qName = QUALITY[name] ? name : 'balanced';
      this.q = QUALITY[this.qName];
      if (REDUCED) this.q = { ...this.q, fx: false, breath: false };
      this.bgSig = '';
      this.resize();
      this.wake();
    },

    setTalking(id) { this.talkingTo = id; this.wake(); },
    setCalendar(info) { this.calInfo = info; this.wake(); },
    setProgress(p) { this.progress = p || {}; this.wake(); },
    cat() { return this.critters.find((c) => c.id === '__cat'); },
    petNear() { const c = this.cat(); return !!(c && this.player && !this.nearId && Math.hypot(c.x - this.player.x, c.y - this.player.y) < 1.6); },
    petCat() {
      const c = this.cat();
      if (!c) return;
      c.heartsUntil = c.t + 2.6; if (c.mode === 'sleep') c.mode = 'sit'; c.path = []; c.timer = 4;
      c.faceToward(this.player);
      c.speak(pick(['เหมียว~', 'พรืดด…', 'เมี้ยว ❤']), 2.2);
      this.wake();
    },
    setStats(s) { this.stats = s || {}; this.wake(); },
    setInset(px) { this.inset = px; this.wake(); },
    setReview(r) { this.review = r || {}; this.wake(); },
    setUsage(u) { this.usage = u; this.usageSig = u ? u.total.toFixed(3) + u.per.map((p) => p.id + p.cost.toFixed(3)).join() : ''; this.wake(); },
    setCI(ci) { this.ci = ci || null; this.nightSig = ''; this.wake(); },
    // music on the PC (app.js "now playing"): the speakers you put down show it, your character wears headphones
    setMusic(m) { this.music = m && m.on ? m : null; this.wake(); },
    setCodeMap(map) { this.codemap = map || null; this.codemapVer = (this.codemapVer || 0) + 1; this.wake(); },
    setLimits(l) { this.limits = l; this.limitsSig = l && l.ok ? l.items.map((x) => x.pct).join() : ''; this.wake(); },
    // tests failed after this agent's edit: they walk over to the test tower and scratch their head
    ciFail(id) {
      const ch = this.chars.get(id), tw = this.world && this.world.ciTower;
      if (!ch || !tw || (ch.agent.status === 'working' && ch.agent.current)) return;
      const spot = nearestFree(this.world, tw.x, tw.y + 1);
      if (spot && ch.goTo(spot[0], spot[1], { kind: 'ci', face: 'N' })) ch.visiting = false;
      this.wake();
    },
    seatFree(st) {
      if (st.spot && st.spot.taken && st.spot.taken !== '__player') return false;
      if (st.meetIdx != null && this.meeting && st.meetIdx < this.meeting.attendees.length) return false;
      const ch = st.owner && this.chars.get(st.owner);
      if (ch && (ch.mode === 'desk' || (ch.mode === 'walk' && ch.goal && ch.goal.kind === 'desk'))) return false;
      return true;
    },
    seatNear() {
      if (!this.player || !this.world || this.player.seat) return null;
      let best = null, bd = Infinity;
      for (const st of this.world.playerSeats) {
        const d = Math.hypot(st.x - this.player.x, st.y - this.player.y);
        if (d < (st.reach || 1.35) && d < bd && this.seatFree(st)) { bd = d; best = st; }
      }
      return best;
    },
    sitAt(st) {
      const p = this.player;
      if (!p || !this.seatFree(st)) return false;
      const go = () => {
        if (!this.seatFree(st)) return;
        p.sitOn(st);
        const L = this.laptop, o = !L.carried && L.o;
        if (o && o.type !== 'desk' && o.type !== 'bossdesk' && Math.hypot(st.x - (o.x + (o.w || 1) / 2), st.y - (o.y + (o.d || 1) / 2)) < 1.7) {
          const f = /^[NSEW]$/.test(st.dir) ? st.dir : this.lapFace(o, st.x, st.y);
          if (f !== L.face) { L.face = f; this.lapSave(); this.wake(); }
        }
      };
      if (Math.hypot(st.x - p.x, st.y - p.y) < (st.reach || 1.35)) { go(); this.wake(); return true; }
      const out = st.out && this.world.block[st.out[1]] && this.world.block[st.out[1]][st.out[0]] === false ? st.out : null;
      const g = out || nearestFree(this.world, Math.floor(st.x), Math.floor(st.y));
      return !!(g && p.walkTo(g[0], g[1], go));
    },
    /* ---------- drinks ---------- */
    cupsLoad() {
      let saved = [];
      try { saved = JSON.parse(localStorage.getItem('ao.cups') || '[]'); } catch { saved = []; }
      const bySurf = new Map(this.world.surfaces.map((o) => [surfKey(o), o]));
      this.cups = (Array.isArray(saved) ? saved : []).map((c) => ({ ...c, o: bySurf.get(c.surf) })).filter((c) => c.o && c.slot < cupSlots(c.o).length).slice(-60);
      this.cupSeq = this.cups.reduce((m, c) => Math.max(m, c.id || 0), 0);
    },
    cupsSave() {
      try { localStorage.setItem('ao.cups', JSON.stringify(this.cups.map(({ o, ...c }) => c))); } catch { /* ignore */ }
    },
    freeSlot(o) {
      if (!o) return -1;
      const used = new Set(this.cups.filter((c) => c.o === o).map((c) => c.slot));
      for (let i = 0; i < cupSlots(o).length; i++) if (!used.has(i)) return i;
      return -1;
    },
    putDown(who, o) {
      const slot = this.freeSlot(o);
      if (slot < 0 || !who.holding) return false;
      this.cups.push({ id: ++this.cupSeq, surf: surfKey(o), o, slot, kind: who.holding.kind, full: who.holding.full, by: who.id, at: Date.now() });
      this.cupsSave();
      this.wake();
      return true;
    },
    cupPos(cp) { return cupSlots(cp.o)[cp.slot]; },
    // what G (or E with nobody to talk to) would do here
    cupTarget() {
      const p = this.player;
      if (!p || !this.world || !this.cups) return null;
      const d = (x, y) => Math.hypot(x - p.x, y - p.y);
      if (p.holding) {
        const bin = this.world.trashes.find((o) => d(o.x + 0.5, o.y + 0.5) < 1.5);
        if (bin) return { act: 'bin', o: bin, label: 'ทิ้งแก้ว', at: [bin.x + 0.5, bin.y + 0.5, 0.9] };
        let best = null, bd = 1.7;
        for (const o of this.world.surfaces) {
          const slot = this.freeSlot(o);
          if (slot < 0) continue;
          const sp = cupSlots(o)[slot], dist = d(sp.x, sp.y);
          if (dist < bd) { bd = dist; best = { act: 'put', o, label: 'วางแก้ว', at: [sp.x, sp.y, sp.z + 0.5] }; }
        }
        return best;
      }
      let best = null, bd = 1.5;
      for (const cp of this.cups) { const sp = this.cupPos(cp), dist = d(sp.x, sp.y); if (dist < bd) { bd = dist; best = { act: 'take', cup: cp, label: 'หยิบแก้ว', at: [sp.x, sp.y, sp.z + 0.5] }; } }
      if (best) return best;
      // the nearest machine; the long coffee counter counts from its nearest point
      let pick = null, pd = 1.6;
      for (const dr of this.world.drinks) {
        const o = dr.o, dist = d(clamp(p.x, o.x + 0.5, o.x + o.w - 0.5), o.y + 0.5);
        if (dist < pd) { pd = dist; pick = dr; }
      }
      if (!pick) return null;
      const o = pick.o;
      return { act: 'drink', kind: pick.kind, o, label: DRINK_TEXT[pick.kind][1], at: [clamp(p.x, o.x + 0.5, o.x + o.w - 0.5), o.y + 0.5, pick.kind === 'coffee' ? 1.6 : 2.2] };
    },
    cupAction(tg = this.cupTarget()) {
      const p = this.player;
      if (!tg || !p) return false;
      if (tg.act === 'bin') { p.holding = null; p.speak('♻️', 1.4); }
      else if (tg.act === 'put') { if (!this.putDown(p, tg.o)) return false; p.holding = null; }
      else if (tg.act === 'take') {
        this.cups = this.cups.filter((c) => c !== tg.cup);
        this.cupsSave();
        p.holding = { kind: tg.cup.kind, full: tg.cup.full };
      } else if (tg.act === 'drink') { p.holding = { kind: tg.kind, full: true }; p.speak(DRINK_TEXT[tg.kind][0], 1.6); }
      this.wake();
      return true;
    },
    // a click on a cup, a drink machine, a bin, or (while holding) a desk
    cupClick(wx, wy) {
      const p = this.player;
      if (!p || !this.cups) return false;
      const go = (o, tg) => {
        const spot = nearestFree(this.world, o.x + (o.w > 1 ? 1 : 0), o.y + o.d);
        const act = () => this.cupAction(tg);
        if (!spot || !p.walkTo(spot[0], spot[1], act)) act();
        this.follow = true; this.camTarget = null;
        return true;
      };
      const at = (o) => hit(objRect(o), { x: wx, y: wy, w: 1, h: 1 });
      if (!p.holding) {
        for (const cp of this.cups) {
          const sp = this.cupPos(cp), [cx, cy] = PE(sp.x, sp.y, sp.z);
          if (Math.abs(wx - cx) < 8 && wy > cy - 14 && wy < cy + 4) return go(cp.o, { act: 'take', cup: cp });
        }
        for (const dr of this.world.drinks) if (at(dr.o)) return go(dr.o, { act: 'drink', kind: dr.kind, o: dr.o });
        return false;
      }
      for (const o of this.world.trashes) if (at(o)) return go(o, { act: 'bin', o });
      for (const o of this.world.surfaces) if (this.freeSlot(o) >= 0 && at(o)) return go(o, { act: 'put', o });
      return false;
    },
    // drinks go cold: after a few minutes a cup is empty
    ageCups() {
      const now = Date.now();
      let changed = false;
      for (const c of this.cups) if (c.full && now - c.at > 4 * 60000) { c.full = false; changed = true; }
      if (changed) { this.cupsSave(); this.wake(); }
    },
    /* ---------- your notebook: carried with you, or left on a table ---------- */
    laptop: { carried: true },
    laptopOpen: false,
    // where you were when the app last closed (office or home, the spot, the way you faced, sitting or lying): you start there again
    posSave() {
      const p = this.player;
      if (!p || !this.world || this.liftBusy) return;
      const s = JSON.stringify({ scene: this.scene, x: +p.x.toFixed(2), y: +p.y.toFixed(2), dir: p.dir, sit: !!p.seat });
      if (s === this.posLast) return;
      this.posLast = s;
      try { localStorage.setItem('ao.pos', s); } catch { /* ignore */ }
    },
    posRestore() {
      let v = null;
      try { v = JSON.parse(localStorage.getItem('ao.pos') || 'null'); } catch { v = null; }
      if (!v || !Number.isFinite(v.x) || !Number.isFinite(v.y)) return;
      const p = this.player;
      if (v.scene === 'village') { if (!this.villageOn) return; this.setScene('village', { x: v.x, y: v.y, dir: v.dir }); }
      const w = this.world, tx = Math.floor(v.x), ty = Math.floor(v.y);
      const seat = v.sit && w.playerSeats.find((st) => Math.hypot(st.x - v.x, st.y - v.y) < 0.15 && this.seatFree(st));
      // the room may have changed since (a piece of furniture there now, fewer rooms): the nearest free tile
      const ok = w.block[ty] && w.block[ty][tx] === false;
      const g = ok ? [tx, ty] : nearestFree(w, Math.min(Math.max(tx, 0), w.W - 1), Math.min(Math.max(ty, 0), w.H - 1));
      if (!g) return;
      if (ok && !seat) { p.x = v.x; p.y = v.y; } else { p.x = g[0] + 0.5; p.y = g[1] + 0.5; }
      if (['N', 'S', 'E', 'W'].includes(v.dir)) p.dir = v.dir;
      if (seat) p.sitOn(seat);
    },
    lapLoad() {
      let saved = null;
      try { saved = JSON.parse(localStorage.getItem('ao.laptop') || 'null'); } catch { saved = null; }
      const surf = (k) => this.world.surfaces.find((o) => surfKey(o) === k);
      if (saved && saved.surf && surf(saved.surf)) this.laptop = { carried: false, o: surf(saved.surf), face: /^[NSEW]$/.test(saved.face || '') ? saved.face : 'N' };
      else if (saved && saved.carried) this.laptop = { carried: true };
      else this.laptop = this.world.bossDesk ? { carried: false, o: this.world.bossDesk } : { carried: true };   // first day: on your desk
    },
    lapSave() {
      try { localStorage.setItem('ao.laptop', JSON.stringify(this.laptop.carried ? { carried: true } : { surf: surfKey(this.laptop.o), face: this.laptop.face || 'N' })); } catch { /* ignore */ }
      if (this.onLaptop) this.onLaptop(this.laptopWhere());
    },
    lapPos() { const sp = !this.laptop.carried && this.laptop.o && this.scene !== 'village' ? lapSpot(this.laptop.o) : null; if (sp) sp.face = this.laptop.face || 'N'; return sp; },
    // which way a notebook put on table o faces: towards whoever sits there. A desk is used from its front; at a table you
    // can sit round, the side you are on (stools behind the high table in the games room, either side of a bistro table)
    lapFace(o, x, y) {
      if (o.type === 'desk' || o.type === 'bossdesk') return 'N';
      const dx = x - (o.x + (o.w || 1) / 2), dy = y - (o.y + (o.d || 1) / 2);
      return Math.abs(dy) >= Math.abs(dx) ? (dy > 0 ? 'N' : 'S') : dx > 0 ? 'W' : 'E';
    },
    // where it is, in words (for the notebook's menu bar)
    laptopWhere() {
      if (this.laptop.carried) return 'ถือติดตัว';
      const o = this.laptop.o;
      if (this.scene === 'village') return 'วางไว้ที่ออฟฟิศ';
      if (o.type === 'bossdesk') return 'วางที่โต๊ะคุณ';
      if (o.type === 'desk' && o.owner) { const a = this.agents.get(o.owner); if (a) return `วางที่โต๊ะ${a.name}`; }
      const z = this.world.zones.find((z) => o.x >= z.x && o.x < z.x + z.w && o.y >= z.y && o.y < z.y + z.d);
      return z ? `วางที่${z.name}` : 'วางบนโต๊ะ';
    },
    // is the notebook with you (in your hands, or on the table you stand or sit at)? only then the app opens as the notebook
    laptopHere() {
      if (this.laptop.carried) return true;
      const sp = this.lapPos(), p = this.player;
      return !!(sp && p && Math.hypot(sp.x - p.x, sp.y - p.y) < 1.8);
    },
    watchLaptop() {
      const h = this.laptopHere();
      if (h !== this.lapHere) { this.lapHere = h; if (this.onLapHere) this.onLapHere(h); }
    },
    setLaptopOpen(on) { if (this.laptopOpen !== !!on) { this.laptopOpen = !!on; this.wake(); } },
    // the notebook covers the office: the walking keys stop (and a key held down when it opened lets go)
    // Live Preview on the desk of the person it belongs to: a small copy of the latest picture; null = off
    setDeskWeb(id, img) {
      if (!id && !this.deskWeb) return;
      if (id) {
        const w = Math.min(560, img.width), cv = document.createElement('canvas');
        cv.width = w; cv.height = Math.round(img.height * w / img.width);
        const g = cv.getContext('2d');
        g.imageSmoothingQuality = 'high';
        g.drawImage(img, 0, 0, cv.width, cv.height);
        this.deskWeb = { id, img: cv, v: ((this.deskWeb && this.deskWeb.v) || 0) + 1 };
      } else this.deskWeb = null;
      this.wake();
    },
    // is the pointer on that screen?
    deskWebAt(e) {
      const web = this.deskWeb, a = web && this.agents.get(web.id);
      if (!a || !this.world || !this.view || this.scene === 'village') return null;
      const d = this.world.dyns.find((x) => x.o && x.o.type === 'desk' && x.o.owner === a.id);
      if (!d) return null;
      const [dx, dy, z, w, h] = PC_FACES[pcOf(a)][0];
      const at = (u, v) => this.scr(d.o.x + dx + u * w, d.o.y + dy, z + v * h + (d.el || 0));
      const r = this.canvas.getBoundingClientRect(), x = (e.clientX - r.left) * this.dpr, y = (e.clientY - r.top) * this.dpr;
      const q = [at(0, 0), at(1, 0), at(1, 1), at(0, 1)], side = q.map((p, i) => { const n = q[(i + 1) % 4]; return Math.sign((n[0] - p[0]) * (y - p[1]) - (n[1] - p[1]) * (x - p[0])); });
      return side.every((v) => v >= 0) || side.every((v) => v <= 0) ? a.id : null;
    },
    setCover(on) { this.uiCover = !!on; if (on) this.keys = {}; },
    // what G does with the notebook here: pick it up from the table, or put it down on the nearest free table
    lapTarget() {
      const p = this.player;
      if (!p || !this.world || this.scene === 'village' || p.holding) return null;
      const d = (x, y) => Math.hypot(x - p.x, y - p.y);
      if (!this.laptop.carried) {
        const sp = this.lapPos();
        return sp && d(sp.x, sp.y) < 1.6 ? { act: 'take', label: 'หยิบโน้ตบุ๊กไปด้วย', at: [sp.x, sp.y, sp.z + 0.6] } : null;
      }
      let best = null, bd = 1.7;
      for (const o of this.world.surfaces) {
        const sp = lapSpot(o), dist = sp && d(sp.x, sp.y);
        if (sp && dist < bd) { bd = dist; best = { act: 'put', o, label: 'วางโน้ตบุ๊ก', at: [sp.x, sp.y, sp.z + 0.6] }; }
      }
      return best;
    },
    lapAction(tg = this.lapTarget()) {
      if (!tg) return false;
      this.laptop = tg.act === 'take' ? { carried: true } : { carried: false, o: tg.o, face: this.player ? this.lapFace(tg.o, this.player.x, this.player.y) : 'N' };
      if (this.player) this.player.speak('💻', 1.2);
      this.lapSave();
      this.wake();
      return true;
    },
    usables() {
      const w = this.world;
      return [...[['inbox', w.bossDesk], ['ci', w.ciTower], ['cost', w.costBoard], ['airules', w.aiBoard], ['calendar', w.wallCal], ['guide', w.guideShelf], ['codemap', w.codeTable], ['lift', w.lift], ['hometv', w.homeTv], ['shop', w.shop], ['lights', w.lightPanel], ['news', w.newsBoard]], ...w.objects.filter((o) => o.type === 'arcade' || o.type === 'pooltable').map((o) => [o.type === 'arcade' ? 'arcade' : 'pool', o])];
    },
    objectNear() {
      if (!this.player || !this.world) return null;
      let best = null, bd = 2.1;
      for (const [kind, o] of this.usables()) {
        if (!o) continue;
        const d = Math.hypot(o.x + o.w / 2 - this.player.x, o.y + o.d / 2 - this.player.y) - (o.reach ? o.reach - 2.1 : 0);
        if (d < bd) { bd = d; best = kind; this.nearObj = o; }
      }
      const sp = this.lapPos();
      if (sp && Math.hypot(sp.x - this.player.x, sp.y - this.player.y) < Math.min(bd, 1.6)) best = 'laptop';
      return best;
    },
    useObject(kind) {
      if (kind === 'lights') { const on = this.toggleLights(); if (this.onObject) this.onObject(on ? 'lights-on' : 'lights-off'); return; }
      // the office lift opens the floor panel (one floor per project, G = the village); from the village it goes straight up
      if (kind === 'lift') return this.scene === 'village' || !this.onObject ? this.goScene(this.scene === 'village' ? 'office' : 'village') : this.onObject('lift');
      if (kind === 'shop' && this.scene !== 'village' && this.world.shop && this.q.fx) {
        // the eternal flame answers: golden sparks rise from the altar
        const a = this.world.shop, [px, py] = PE(a.x + 1, a.y + 0.5, 1.6);
        for (let i = 0; i < 40; i++) this.particles.push({ x: px + rand(-14, 14), y: py + rand(-4, 4), vx: rand(-30, 30), vy: rand(-150, -60), g: 120, life: rand(0.8, 1.5), color: pick(['#ffd34d', '#ffc845', '#fff3c4', '#ffb347']), s: rand(1.6, 3), rot: rand(0, 6) });
        this.wake();
      }
      if (this.onObject) this.onObject(kind);
    },
    /* ---------- the village: ride the lift down, home across the street ---------- */
    scene: 'office',
    // the village (floor G) is closed for now (user, 18 Dec 2026): no way down, and a saved spot there starts you in the office.
    // Set true to open it again: the lift list, the Dock and Ctrl+K follow this flag
    villageOn: false,
    // the lift doors close, the world swaps behind them, they open on the other floor
    goScene(next) {
      if (this.liftBusy || next === this.scene || !this.world || !this.player) return;
      if (next === 'village' && !this.villageOn) return;
      this.liftBusy = true;
      const fx = this.liftFx;
      fx.querySelector('b').textContent = next === 'village' ? '▼  G · หมู่บ้าน' : `▲  ${this.floor ? `ชั้น ${this.floor} · ` : ''}${this.floorName || this.officeName || 'ออฟฟิศ'}`;
      fx.classList.add('on');
      requestAnimationFrame(() => fx.classList.add('shut'));
      const slow = REDUCED ? 0.4 : 1;
      setTimeout(() => this.setScene(next), 720 * slow);
      setTimeout(() => fx.classList.remove('shut'), 1250 * slow);
      setTimeout(() => { fx.classList.remove('on'); this.liftBusy = false; }, 2000 * slow);
    },
    // riding to another floor (another project): the doors shut on the label, the app switches the project behind them,
    // then liftOpen() opens them with you stepping out of the lift (liftBusy blocks a second ride meanwhile)
    liftClose(label) {
      if (this.liftBusy || !this.world || !this.player) return Promise.resolve(false);
      this.liftBusy = true;
      const fx = this.liftFx;
      fx.querySelector('b').textContent = label;
      fx.classList.add('on');
      requestAnimationFrame(() => fx.classList.add('shut'));
      return new Promise((ok) => setTimeout(() => ok(true), 720 * (REDUCED ? 0.4 : 1)));
    },
    liftOpen() {
      const fx = this.liftFx, slow = REDUCED ? 0.4 : 1;
      if (!this.liftBusy) return;
      if (this.scene === 'village') this.setScene('office');
      else this.toLift();
      setTimeout(() => fx.classList.remove('shut'), 250 * slow);
      setTimeout(() => { fx.classList.remove('on'); this.liftBusy = false; }, 1000 * slow);
    },
    toLift() {
      const p = this.player, e = this.world && this.world.lift;
      if (!p || !e) return;
      if (p.seat && p.seat.spot && p.seat.spot.taken === '__player') p.seat.spot.taken = null;
      Object.assign(p, { seat: null, sit: false, sitZ: 0, mode: 'stand', path: [], onArrive: null, x: e.x + 1.5, y: e.y + 0.5, dir: 'E' });
      const [px, py] = PE(p.x, p.y, 1);
      Object.assign(this, { cam: { x: px, y: py }, camTarget: null, camGoal: null, follow: true, chase: null, clickMarker: null });
      this.wake();
    },
    setScene(next, at) {
      if (next === this.scene || !this.player) return;
      const p = this.player;
      if (p.seat && p.seat.spot && p.seat.spot.taken === '__player') p.seat.spot.taken = null;
      Object.assign(p, { seat: null, sit: false, sitZ: 0, mode: 'stand', path: [], onArrive: null });
      if (next === 'village') {
        this.saved = { world: this.world, chars: this.chars, critters: this.critters, chats: this.chats };
        if (!this.village || this.villageName !== this.officeName) { this.village = buildVillage(this.officeName); placeExtras(this.village, [], this.fest); buildItems(this.village); this.villageName = this.officeName; }
        this.world = this.village; this.chars = new Map(); this.critters = villageFolk(this); this.chats = [];
        const s = at || this.village.start;
        p.x = s.x; p.y = s.y; p.dir = (at && at.dir) || 'S';
      } else {
        const sv = this.saved; this.saved = null;
        if (!sv) return;
        this.world = sv.world; this.chars = sv.chars; this.critters = sv.critters; this.chats = sv.chats || [];
        for (const ch of this.chars.values()) { const a = this.agents.get(ch.id); if (a) { ch.agent = a; ch.look = a.look; ch.name = a.name; } }
        const e = this.world.lift, s = at || (e ? { x: e.x + 1.5, y: e.y + 0.5 } : this.world.start);
        p.x = s.x; p.y = s.y; p.dir = (at && at.dir) || 'E';
      }
      this.scene = next;
      this.worldVer++;
      Object.assign(this, { cache: null, prev: new Map(), lastFrame: null, nightSig: '', nearId: null, chase: null, clickMarker: null, hoverPath: null, hoverTile: null, camTarget: null, camGoal: null, follow: true });
      if (this.zoom < 1.5) this.zoom = 1.9;
      this.resize();
      const [px, py] = PE(p.x, p.y, 1);
      this.cam = { x: px, y: py };
      if (this.onScene) this.onScene(next);
      this.wake();
    },
    // someone needs you while you are home: they come out of the company door and walk over to you
    homeVisit(id, msg) {
      if (this.scene !== 'village' || !this.player) return false;
      const a = this.agents.get(id);
      if (!a) return false;
      const was = this.chars.get(id);
      if (was && !was.gone) { was.msg = msg; if (was.state === 'wait') { was.speak(msg, 9); was.leaveAt = was.t + 50; } else if (was.state === 'leave') { was.state = 'come'; was.goToPlayer(); } return true; }
      const v = new Visitor(this, a, msg);
      this.chars.set(id, v);
      if (!v.goToPlayer()) v.arrive();
      this.wake();
      return true;
    },
    setFlags(f) { this.flags = f || {}; this.wake(); },
    setMeeting(m) { this.meeting = m && (m.status === 'gathering' || m.status === 'live') ? m : null; this.wake(); },
    meetingSeatFor(id) {
      if (!this.meeting || !this.world) return null;
      const i = this.meeting.attendees.indexOf(id);
      return i >= 0 ? this.world.meetingSeats[i % this.world.meetingSeats.length] : null;
    },
    zones() { return this.world ? this.world.zones.map((z) => ({ id: z.id, name: z.name, kind: z.kind, color: z.color })) : []; },

    /* ---------- the season's decorations: from the date (Bangkok), or one picked to try (setFestival) ---------- */
    festKey() { const f = this.festOverride; return f === 'off' ? null : FESTS[f] ? f : festivalOn(); },
    festival() { const k = this.fest, F = FESTS[k]; return F ? { key: k, name: F.name, icon: F.icon, hello: F.hello } : null; },
    festivals() { return Object.entries(FESTS).map(([key, F]) => ({ key, name: F.name, icon: F.icon })); },
    setFestival(mode) { this.festOverride = mode || ''; return this.checkFestival(); },
    // called now and then: the day changed (or the pick did) = the decorations change
    checkFestival() { if (this.world && this.festKey() !== this.fest) this.refreshExtras(); return this.festival(); },
    // put down your pieces and the season's ones again, on the office (also while you are home) and the village
    refreshExtras() {
      this.fest = this.festKey();
      const office = this.scene === 'village' ? this.saved && this.saved.world : this.world;
      if (office) { placeExtras(office, this.decor, this.fest); buildItems(office); }
      if (this.village) { placeExtras(this.village, [], this.fest); buildItems(this.village); }
      // whoever sat on a piece that went away gets up and picks again
      const chars = [...this.chars.values(), ...(this.saved ? this.saved.chars.values() : [])];
      for (const ch of chars) if (ch.spot && ch.spot.extra && !(office && office.spots.includes(ch.spot))) { ch.spot = null; if (ch.mode === 'stand') { ch.sit = false; ch.sitZ = 0; ch.timer = 0.5; } }
      const p = this.player;
      if (p && p.seat && p.seat.spot && p.seat.spot.extra && !this.world.spots.includes(p.seat.spot)) p.standUp();
      this.worldVer++;
      Object.assign(this, { cache: null, prev: new Map(), lastFrame: null, nightSig: '' });
      if (this.decorEdit) this.decorEdit.probe = this.decorProbe();
      this.decorTell();
      this.wake();
    },
    decorTell() { if (this.onDecorState) this.onDecorState(); },

    /* ---------- arranging the office yourself: pick a piece, put it down, pick up what you placed ---------- */
    // a new list from the server; true = it differs (kept while you hold a piece you picked up: yours is newer)
    takeDecor(list) {
      const next = Array.isArray(list) ? list.map((x) => ({ ...x })) : [];
      if ((this.decorEdit && this.decorEdit.from) || JSON.stringify(next) === JSON.stringify(this.decor || [])) return false;
      this.decor = next;
      return true;
    },
    setDecor(list) { if (this.takeDecor(list) && this.world) this.refreshExtras(); },
    decorCatalog() { return Object.entries(DECOR).map(([t, d]) => ({ t, name: d.name, vs: d.vs || 1, rot: !!d.rot })); },
    decorBad() { const w = this.scene === 'village' ? this.saved && this.saved.world : this.world; return (w && w.decorBad) || 0; },
    decorThumb(t, v = 0, size = 64) {
      if (!DECOR[t] && !FEST_ITEMS[t]) return '';
      // drawn at full size, cropped to what was drawn, then fitted into the thumbnail
      const big = document.createElement('canvas');
      big.width = big.height = 360;
      const b = big.getContext('2d');
      const o = decorObject({ t, v }, 0, 0), r = objRect(o);
      b.setTransform(1, 0, 0, 1, 180 - (r.x + r.w / 2), 180 - (r.y + r.h / 2));
      b.lineJoin = 'round'; b.lineCap = 'round';
      drawObject(b, o, { office: this, t: 0, dark: 0 });
      const px = b.getImageData(0, 0, 360, 360).data;
      let x0 = 360, y0 = 360, x1 = 0, y1 = 0;
      for (let y = 0; y < 360; y++) for (let x = 0; x < 360; x++) if (px[(y * 360 + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      const cv = document.createElement('canvas');
      cv.width = cv.height = size * 2;
      if (x1 < x0) return cv.toDataURL();
      const w = x1 - x0 + 1, h = y1 - y0 + 1, k = Math.min(2.4, (cv.width * 0.9) / w, (cv.height * 0.9) / h);
      cv.getContext('2d').drawImage(big, x0, y0, w, h, (cv.width - w * k) / 2, (cv.height - h * k) / 2, w * k, h * k);
      return cv.toDataURL();
    },
    decorMode(on) {
      if (on && (this.scene !== 'office' || !this.world)) return false;
      if (!on && this.decorEdit) this.decorCancel();
      this.decorEdit = on ? { hold: null, from: null, tile: null, probe: null, hot: null } : null;
      this.hoverTile = null; this.hoverPath = null; this.hoverKey = null;
      if (this.canvas) this.canvas.style.cursor = 'default';
      this.wake();
      return true;
    },
    decorHold(t, v = 0) {
      const e = this.decorEdit;
      if (!e || !DECOR[t]) return;
      if (e.from) this.decorCancel();
      e.hold = { t, v, r: e.hold && e.hold.t === t ? e.hold.r : 0 };
      e.probe = this.decorProbe();
      this.decorTell();
      this.wake();
    },
    decorRotate() { const h = this.decorEdit && this.decorEdit.hold; if (!h || !DECOR[h.t].rot) return; h.r = h.r ? 0 : 1; this.decorEdit.probe = this.decorProbe(); this.decorTell(); this.wake(); },
    // Esc / right click: a piece you picked up goes back where it was, a new one is dropped
    decorCancel() {
      const e = this.decorEdit;
      if (!e || !e.hold) return false;
      const back = e.from;
      e.hold = null; e.from = null; e.probe = null;
      if (back) { this.decor.splice(back.i, 0, back.item); this.refreshExtras(); } else this.decorTell();
      this.wake();
      return true;
    },
    decorDelete() {
      const e = this.decorEdit;
      if (!e || !e.hold) return false;
      const was = !!e.from;
      e.hold = null; e.from = null; e.probe = null;
      if (was) this.saveDecor();
      this.decorTell();
      this.wake();
      return true;
    },
    decorClear() { if (this.decorEdit) Object.assign(this.decorEdit, { hold: null, from: null, probe: null }); this.decor = []; this.refreshExtras(); this.saveDecor(); },
    saveDecor() { if (this.onDecor) this.onDecor(this.decor.map((x) => ({ ...x }))); },
    decorTile(e) {
      const [wx, wy] = this.toWorldPx(e);
      const [gx, gy] = gridAt(wx, wy);
      return { wx, wy, x: Math.floor(gx), y: Math.floor(gy) };
    },
    // the piece in your hand over the tile under the pointer: where it would go, and whether it may
    decorProbe() {
      const e = this.decorEdit, w = this.world;
      if (!e || !e.hold || !e.tile || this.scene !== 'office') return null;
      const o = decorObject(e.hold, e.tile.x, e.tile.y);
      // centred on the pointer
      Object.assign(o, { x: o.x - Math.floor((o.w - 1) / 2), y: o.y - Math.floor((o.d - 1) / 2) });
      o.ax = o.x + o.w - 1; o.ay = o.y + o.d - 1;
      const t0 = w.tiles[o.y] && w.tiles[o.y][o.x], z = t0 && t0.zone;
      let ok = !!z;
      if (ok) {
        const occ = occupancy(w);
        for (const ch of [...this.chars.values(), this.player]) if (ch && !ch.away) occ.solid.add(`${Math.floor(ch.x)},${Math.floor(ch.y)}`);
        ok = footprintOk(w, o, occ, z);
        if (ok && o.block) { w.objects.push(o); w.rebuildBlock(); ok = reachOk(w); w.objects.pop(); w.rebuildBlock(); }
      }
      return { o, ok, why: !z ? 'วางได้เฉพาะในห้อง' : ok ? '' : 'ตรงนี้ไม่ว่าง หรือจะขวางทางเดิน', item: z ? { t: e.hold.t, v: e.hold.v, r: e.hold.r, z: z.id, x: o.x - z.x, y: o.y - z.y } : null };
    },
    decorPickAt(wx, wy, tx, ty) {
      const mine = this.world.objects.filter((o) => o.decorIdx != null);
      return mine.filter((o) => !o.flat && hit(objRect(o), { x: wx, y: wy, w: 1, h: 1 })).sort((a, b) => b.ax + b.ay - a.ax - a.ay)[0]
        || mine.find((o) => tx >= o.x && tx < o.x + o.w && ty >= o.y && ty < o.y + o.d) || null;
    },
    decorHover(e) {
      const ed = this.decorEdit, p = this.decorTile(e);
      if (!ed.tile || ed.tile.x !== p.x || ed.tile.y !== p.y) { ed.tile = { x: p.x, y: p.y }; ed.probe = this.decorProbe(); }
      const hot = ed.hold ? null : this.decorPickAt(p.wx, p.wy, p.x, p.y);
      if (hot !== ed.hot || ed.hold) { ed.hot = hot; this.wake(); }
      this.canvas.style.cursor = ed.hold ? (ed.probe && ed.probe.ok ? 'copy' : 'not-allowed') : hot ? 'grab' : 'default';
    },
    decorClick(e) {
      const ed = this.decorEdit, p = this.decorTile(e);
      ed.tile = { x: p.x, y: p.y };
      if (ed.hold) {
        const pr = this.decorProbe();
        if (!pr || !pr.ok) { if (this.onDecorMsg) this.onDecorMsg(pr ? pr.why : 'วางได้เฉพาะในออฟฟิศ'); return; }
        this.decor.push(pr.item);
        if (ed.from) { ed.hold = null; ed.from = null; }   // a moved piece is done; a new one stays in your hand for the next
        this.refreshExtras();
        this.saveDecor();
        return;
      }
      const o = this.decorPickAt(p.wx, p.wy, p.x, p.y);
      if (!o) return;
      const item = this.decor[o.decorIdx];
      this.decor.splice(o.decorIdx, 1);
      Object.assign(ed, { from: { i: o.decorIdx, item }, hold: { t: item.t, v: item.v || 0, r: item.r || 0 }, hot: null });
      this.refreshExtras();
    },
    drawDecorOverlay(c, outline) {
      const ed = this.decorEdit;
      c.save();
      c.setLineDash([5 * this.dpr, 4 * this.dpr]);
      for (const o of this.world.objects) {
        if (o.decorIdx == null) continue;
        const on = ed.hot === o;
        for (let j = 0; j < o.d; j++) for (let i = 0; i < o.w; i++) outline(o.x + i, o.y + j, on ? 'rgba(255,200,69,.95)' : 'rgba(255,200,69,.45)', on ? 'rgba(255,200,69,.18)' : null);
      }
      c.restore();
      const p = ed.probe;
      if (!ed.hold || !p) return;
      for (let j = 0; j < p.o.d; j++) for (let i = 0; i < p.o.w; i++) outline(p.o.x + i, p.o.y + j, p.ok ? 'rgba(80,230,140,.95)' : 'rgba(255,90,95,.95)', p.ok ? 'rgba(80,230,140,.18)' : 'rgba(255,90,95,.18)');
      c.save();
      c.setTransform(this.scale, 0, 0, this.scale, this.tx, this.ty);
      c.globalAlpha = p.ok ? 0.78 : 0.42;
      c.lineJoin = 'round'; c.lineCap = 'round';
      drawObject(c, p.o, { office: this, t: this.t, dark: this.day ? this.day.dark : 0 });
      c.restore();
    },
    // end of the day: everyone in waves and says goodbye
    waveAll(lines) {
      let k = 0;
      for (const ch of this.chars.values()) {
        if (ch.away || !ch.agent) continue;
        if (ch.mode !== 'walk' && !ch.sit) { ch.faceToward(this.player); ch.waveUntil = ch.t + 2.4; }
        ch.speak(pick(lines), 2.8, (k++ % 6) * 0.35);
      }
      this.wake();
    },

    load(config, agents) {
      this.officeName = config.office && config.office.name;
      const pcSig = agents.map((a) => `${a.id}:${a.pc || ''}`).join();
      if (this.pcSig !== undefined && pcSig !== this.pcSig && this.scene === 'office') { this.cache = null; this.prev = new Map(); this.lastFrame = null; }
      this.pcSig = pcSig;
      if (this.scene === 'village') {
        const sig = JSON.stringify([config.rooms.map((r) => [r.id, r.name, r.color]), agents.map((a) => [a.id, a.room]), this.officeName]);
        if (sig !== this.sig) {
          const p = this.player, at = { x: p.x, y: p.y, dir: p.dir }, visitors = this.chars;
          this.setScene('office');
          this.load(config, agents);
          this.setScene('village', at);
          for (const [id, v] of visitors) if (!v.gone) this.chars.set(id, v);
          return;
        }
      }
      agents.forEach((a) => this.agents.set(a.id, a));
      for (const id of [...this.agents.keys()]) if (!agents.some((a) => a.id === id)) this.agents.delete(id);
      // one floor per project, numbered in the order they were added; each floor keeps its own furniture
      // (a floor that has never been arranged shows the shared office.decor of before)
      const projects = config.projects || [], fi = projects.findIndex((p) => p.id === config.activeProject), here = projects[fi];
      Object.assign(this, { floor: fi >= 0 ? fi + 1 : 0, floorName: here ? here.name : '' });
      const decorNew = this.takeDecor(here && Array.isArray(here.decor) ? here.decor : config.office && config.office.decor);
      const sig = JSON.stringify([config.rooms.map((r) => [r.id, r.name, r.color]), agents.map((a) => [a.id, a.room]), this.officeName]);
      if (sig !== this.sig) {
        this.sig = sig;
        this.world = buildWorld(config.rooms, agents);
        this.world.brand = this.officeName || 'Deskside Office';   // on the turf wall of the atrium
        this.world.garden = gardenFor(this.world);
        this.fest = this.festKey();
        placeExtras(this.world, this.decor, this.fest);
        buildItems(this.world);
        this.worldVer++;
        this.cache = null;
        this.prev = new Map();
        const old = this.player;
        this.chars = new Map();
        for (const a of agents) this.chars.set(a.id, new AgentChar(this, a));
        this.player = new PlayerChar(this, config.player);
        this.critters = [new Cat(this), new Vacuum(this)];
        this.cupsLoad();
        this.lapLoad();
        if (old && old.x < this.world.W && old.y < this.world.H && !this.world.block[Math.floor(old.y)][Math.floor(old.x)]) { this.player.x = old.x; this.player.y = old.y; }
        if (!old) this.posRestore();   // opening the app: back where you left off
        const [px, py] = PE(this.player.x, this.player.y);
        if (!this.camInit) { this.camInit = true; this.cam = { x: px, y: py }; if (this.canvas.parentElement.clientWidth < 700) { this.resize(); this.zoom = clamp(Math.max(2.2, this.fillZoom()), 1, this.maxZoom()); this.follow = true; } }
        this.resize();
      } else { agents.forEach((a) => this.updateAgent(a)); if (decorNew) this.refreshExtras(); }
      if (this.player) { this.player.look = config.player.look; this.player.name = config.player.name; }
      this.wake();
    },
    updateAgent(a) {
      this.agents.set(a.id, a);
      const ch = this.chars.get(a.id);
      if (ch) { ch.agent = a; ch.look = a.look; ch.name = a.name; }
      this.wake();
    },
    celebrate(id, ok, status) {
      const ch = this.chars.get(id);
      if (!ch || !ok) return;
      ch.doneUntil = ch.t + 4;
      if (status === 'done' && this.q.fx) {
        const [px, py] = PE(ch.x, ch.y, 1.9);
        for (let i = 0; i < 34; i++) this.particles.push({ x: px, y: py, vx: rand(-70, 70), vy: rand(-140, -50), g: 260, life: rand(0.9, 1.6), color: pick(['#ffc845', '#2ec4b6', '#ff5a7a', '#6cb8ff', '#ffffff', '#a48bff']), s: rand(2, 3.6), rot: rand(0, 6) });
      }
      this.wake();
    },
    visit(from, to, reason) { const ch = this.chars.get(from); if (ch && this.chars.has(to)) ch.visits.push({ to, reason }); this.wake(); },
    // a bubble over someone (standup lines, a reply being read out)
    say(id, text, dur = 4) { const ch = this.chars.get(id); if (ch) { ch.speak(text, dur); this.wake(); } },
    // the assistant's round (office-ai.js): steps from a point to a free tile beside someone, or to a point. null = gone home, or no way
    wayTo(from, to) {
      const w = this.world, sx = Math.floor(from.x), sy = Math.floor(from.y);
      if (!w || this.scene !== 'office') return null;
      if (typeof to === 'object') return findPath(w, sx, sy, Math.floor(to.x), Math.floor(to.y));
      const ch = this.chars.get(to);
      if (!ch || ch.away) return null;
      const cx = Math.floor(ch.x), cy = Math.floor(ch.y);
      const beside = (list) => list.map(([dx, dy]) => [cx + dx, cy + dy])
        .filter(([x, y]) => w.block[y] && w.block[y][x] === false && (x === cx || !w.edges.has(`${Math.max(x, cx)},${cy},W`)) && (y === cy || !w.edges.has(`${cx},${Math.max(y, cy)},N`)))
        .map(([x, y]) => findPath(w, sx, sy, x, y)).filter(Boolean).sort((a, b) => a.length - b.length)[0];
      return beside([[0, 1], [1, 0], [0, -1], [-1, 0]]) || beside([[1, 1], [-1, 1], [1, -1], [-1, -1], [0, 2], [2, 0]]) || null;
    },
    // zoomed in: keep the assistant in view on its round. null gives the camera back; dragging the view ends it too
    watch(pos) {
      const w = this.watching;
      if (!pos) {
        this.watching = null;
        if (w && this.camTarget === w.at) Object.assign(this, { camTarget: w.camTarget || (w.follow ? null : w.cam), follow: w.follow });
        return;
      }
      if (this.zoom <= 1.01 || w && this.camTarget !== w.at) return;
      const [x, y] = PE(pos.x, pos.y, 0.8);
      if (w) return void Object.assign(w.at, { x, y });
      this.watching = { at: { x, y }, camTarget: this.camTarget, follow: this.follow, cam: { ...this.cam } };
      this.camTarget = this.watching.at;
    },
    // The assistant is a button over the drawn office, so what stands between it and the camera is drawn once more, on a canvas
    // of its own above it (2.5D; office-ai.js cuts that to the figure's shape). at = its place on the floor, box = the canvas's
    // place on the screen in device px. False = nothing in front.
    frontOf(c, at, box) {
      const w = this.world, d = this.drawn;
      if (!d || !w.statics || this.in3d()) return false;
      const tx = clamp(Math.floor(at.x), 0, w.W - 1), ty = clamp(Math.floor(at.y), 0, w.H - 1), s = this.scale;
      const key = w.keyOf(tx, ty, 5 + (at.x + at.y - tx - ty) / 4);
      const r = { x: (box.x - this.tx) / s, y: (box.y - this.ty) / s, w: box.w / s, h: box.h / s };
      const list = [...w.statics, ...d.items].filter((it) => it.key > key && it.key < Infinity && hit(it.rect, r)).sort((a, b) => a.key - b.key);
      if (!list.length) return false;
      c.setTransform(s, 0, 0, s, this.tx - box.x, this.ty - box.y);
      c.lineJoin = 'round'; c.lineCap = 'round';
      for (const it of list) { c.save(); if (it.id) { c.beginPath(); c.rect(it.rect.x, it.rect.y, it.rect.w, it.rect.h); c.clip(); } it.draw(c, d.ctx); c.restore(); }
      c.setTransform(1, 0, 0, 1, 0, 0);
      // the night lies over the office in a layer of its own
      const k = this.dark.width / this.canvas.width;
      if (this.dark.width > 1 && this.dark.style.display !== 'none') { c.globalCompositeOperation = 'source-atop'; c.drawImage(this.dark, box.x * k, box.y * k, box.w * k, box.h * k, 0, 0, box.w, box.h); c.globalCompositeOperation = 'source-over'; }
      return true;
    },
    // they stop, turn to whoever is telling them, and answer
    told(id, at, text) {
      const ch = this.chars.get(id);
      if (!ch || ch.away) return;
      if (ch.mode === 'stand') { ch.faceToward(at); ch.timer = Math.max(ch.timer || 0, 2.5); }
      this.say(id, text, 3.2);
    },
    // someone walks over to stand next to you; then() once they are there. false = busy or no way through
    summon(id, then) {
      const ch = this.chars.get(id), p = this.player, w = this.world;
      if (!ch || !p || !w || ch.away || this.offHours || ch.agent.meeting || (ch.agent.status === 'working' && ch.agent.current)) return false;
      const px = Math.floor(p.x), py = Math.floor(p.y);
      for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
        const x = px + dx, y = py + dy;
        const ok = dx && dy
          ? (passable(w, px, py, px + dx, py) && passable(w, px + dx, py, x, y)) || (passable(w, px, py, px, py + dy) && passable(w, px, py + dy, x, y))
          : passable(w, px, py, x, y);
        if (!ok) continue;
        if (ch.goTo(x, y, { kind: 'summon', then }, { x: x + 0.5, y: y + 0.5 })) { this.wake(); return true; }
      }
      return false;
    },
    // you play the arcade (app's game panel): up to two idle people come and stand behind you; off = they go back to what they did
    arcadeCrowd(on) {
      const p = this.player, w = this.world, o = this.nearObj;
      const was = [...this.chars.values()].filter((ch) => ch.watching || (ch.goal && ch.goal.kind === 'watch'));
      for (const ch of was) { ch.watching = false; if (ch.mode !== 'walk') ch.timer = rand(1.5, 4); else if (ch.goal && ch.goal.kind === 'watch') ch.goal = { kind: 'stand' }; }
      if (!on || !p || !w || this.scene !== 'office' || this.offHours) return [];
      if (o && o.type === 'arcade') { p.faceToward({ x: o.x + 0.5, y: o.y + 0.5 }); p.path = []; }
      const free = [...this.chars.values()].filter((ch) => !ch.away && !ch.agent.meeting && !(ch.agent.status === 'working' && ch.agent.current) && !ch.visiting && this.talkingTo !== ch.id)
        .sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y)).slice(0, 2);
      const px = Math.floor(p.x), py = Math.floor(p.y), taken = new Set([`${px},${py}`]), got = [];
      for (const ch of free) {
        for (const [dx, dy] of [[1, 1], [-1, 1], [1, 0], [-1, 0], [0, 1], [2, 1], [-2, 1], [1, 2], [-1, 2]]) {
          const x = px + dx, y = py + dy;
          if (taken.has(`${x},${y}`) || !w.block[y] || w.block[y][x] !== false) continue;
          const face = o ? (Math.abs(o.x + 0.5 - (x + 0.5)) > Math.abs(o.y + 0.5 - (y + 0.5)) ? (o.x > x ? 'E' : 'W') : (o.y > y ? 'S' : 'N')) : 'N';
          if (ch.goTo(x, y, { kind: 'watch', face }, { x: x + 0.5, y: y + 0.5 })) { taken.add(`${x},${y}`); got.push(ch.id); break; }
        }
      }
      this.wake();
      return got;
    },
    // photo mode (app.js "photo mode"): the office as one picture, the layers stacked as the page shows them, the CSS
    // grade over it redrawn from the same numbers; name tags and bubbles only if asked
    photoCanvas({ tags = true } = {}) {
      const W = this.canvas.width, H = this.canvas.height;
      const out = document.createElement('canvas');
      out.width = W; out.height = H;
      const c = out.getContext('2d');
      c.drawImage(this.bg, 0, 0, W, H);
      c.save(); c.filter = this.canvas.style.filter || 'none';
      c.drawImage(this.canvas, 0, 0); c.restore();
      c.drawImage(this.dark, 0, 0, W, H);
      const g = this.grade && getComputedStyle(this.grade);
      if (g) {
        const v = (k, d) => { const s = g.getPropertyValue(k).trim(); return s || d; };
        const leak = parseFloat(v('--leak', '0')) || 0, tone = parseFloat(v('--tone', '0.3')) || 0, vig = parseFloat(v('--vig', '0.26')) || 0;
        const lc = v('--leak-col', '255,236,190'), warm = v('--warm', '#ffe0a8'), cool = v('--cool', '#36589e');
        const fill = (grad, a) => { c.globalAlpha = a; c.fillStyle = grad; c.fillRect(0, 0, W, H); c.globalAlpha = 1; };
        const tg = c.createLinearGradient(W * 0.68, 0, W * 0.32, H);
        tg.addColorStop(0, warm); tg.addColorStop(0.55, rgba(warm, 0)); tg.addColorStop(1, cool);
        fill(tg, tone * 0.35);
        const R = Math.max(W, H) * 0.62, lg = c.createRadialGradient(W * 0.88, 0, 0, W * 0.88, 0, R);
        lg.addColorStop(0, `rgba(${lc},.45)`); lg.addColorStop(0.42, `rgba(${lc},.12)`); lg.addColorStop(1, `rgba(${lc},0)`);
        fill(lg, leak);
        const vg = c.createRadialGradient(W / 2, H * 0.48, Math.min(W, H) * 0.42, W / 2, H * 0.48, Math.hypot(W, H) * 0.55);
        vg.addColorStop(0, 'rgba(12,20,48,0)'); vg.addColorStop(1, 'rgba(12,20,48,.6)');
        fill(vg, vig);
      }
      if (tags) c.drawImage(this.ui, 0, 0, W, H);
      return out;
    },
    // a game of pool at the snooker table (app.js "pool"): your opponent walks to the cue spot across from you and holds
    // a cue, up to two idle people come to watch; off = all back to what they were doing. Returns [opponent?, ...watchers]
    poolCrowd(on, rivalId) {
      const p = this.player, w = this.world;
      for (const ch of this.chars.values()) {
        if (!ch.watching && !(ch.goal && (ch.goal.kind === 'watch' || ch.goal.pool))) continue;
        ch.watching = false;
        if (ch.poolSpot) { ch.releaseSpot(); ch.poolSpot = false; }
        if (ch.mode !== 'walk') ch.timer = rand(1.5, 4); else ch.goal = { kind: 'stand' };
      }
      const o = w && (this.nearObj && this.nearObj.type === 'pooltable' ? this.nearObj : w.objects.find((x) => x.type === 'pooltable'));
      if (!on || !p || !o || this.scene !== 'office' || this.offHours) return [];
      const c = { x: o.x + 1.5, y: o.y + 1 };
      p.faceToward(c); p.path = [];
      const free = (ch) => ch && !ch.away && !ch.agent.meeting && !(ch.agent.status === 'working' && ch.agent.current) && !ch.visiting && this.talkingTo !== ch.id;
      const got = [];
      const rival = rivalId && this.chars.get(rivalId);
      if (free(rival)) {
        const s = w.spots.filter((s) => s.cue && Math.hypot(s.x - c.x, s.y - c.y) < 2.6 && (!s.taken || s.taken === rival.id))
          .sort((a, b) => Math.hypot(b.x - p.x, b.y - p.y) - Math.hypot(a.x - p.x, a.y - p.y))[0];
        if (s && rival.goTo(Math.floor(s.x), Math.floor(s.y), { kind: 'spot', spot: s, pool: true }, { x: s.x, y: s.y })) got.push(rival.id);
      }
      const px = Math.floor(p.x), py = Math.floor(p.y), taken = new Set([`${px},${py}`]);
      const watchers = [...this.chars.values()].filter((ch) => ch.id !== rivalId && free(ch)).sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y)).slice(0, 2);
      for (const ch of watchers) {
        for (const [dx, dy] of [[1, 1], [-1, 1], [1, 0], [-1, 0], [0, 1], [2, 1], [-2, 1], [1, 2], [-1, 2]]) {
          const x = px + dx, y = py + dy;
          if (taken.has(`${x},${y}`) || !w.block[y] || w.block[y][x] !== false) continue;
          const face = Math.abs(c.x - (x + 0.5)) > Math.abs(c.y - (y + 0.5)) ? (c.x > x ? 'E' : 'W') : (c.y > y ? 'S' : 'N');
          if (ch.goTo(x, y, { kind: 'watch', face }, { x: x + 0.5, y: y + 0.5 })) { taken.add(`${x},${y}`); got.push(ch.id); break; }
        }
      }
      this.wake();
      return got;
    },
    select(id) { this.selected = id; this.wake(); },
    talk(id) {
      const ch = this.chars.get(id);
      if (ch && this.player) this.player.faceToward(ch);
      if (ch && ch.state === 'wait') ch.leaveAt = ch.t + 25;   // a visitor at home stays while you talk
      if (this.onTalk) this.onTalk(id);
      this.wake();
    },
    walkToAgent(id, then) {
      const ch = this.chars.get(id);
      if (!ch || !this.player || ch.away) return;   // gone home: talk by phone
      this.follow = true; this.camTarget = null; this.wake();
      if (Math.hypot(ch.x - this.player.x, ch.y - this.player.y) < 1.6) { if (then) then(); return; }
      const tx = Math.floor(ch.x), ty = Math.floor(ch.y);
      const opts = [[0, 1], [1, 0], [0, -1], [-1, 0], [1, 1], [-1, 1], [0, 2], [2, 0]].map(([dx, dy]) => [tx + dx, ty + dy])
        .filter(([x, y]) => this.world.block[y] && this.world.block[y][x] === false);
      for (const [x, y] of opts) if (this.player.walkTo(x, y, then)) return;
    },
    cycleAgent(dir) {
      if (!this.player || !this.chars.size) return;
      const list = [...this.chars.values()].filter((c) => !c.away).sort((a, b) => Math.hypot(a.x - this.player.x, a.y - this.player.y) - Math.hypot(b.x - this.player.x, b.y - this.player.y));
      const order = list.map((c) => c.id);
      const cur = this.cycleId && order.includes(this.cycleId) ? this.cycleId : this.nearId;
      let i = cur ? order.indexOf(cur) + dir : 0;
      if (cur === this.nearId && !this.cycleId) i = this.nearId ? 1 : 0;
      i = (i + order.length) % order.length;
      this.cycleId = order[i];
      this.select(this.cycleId);
      if (this.onSelect) this.onSelect(this.cycleId);
      this.walkToAgent(this.cycleId);
      this.chase = { id: this.cycleId, tries: 6 };
      if (this.zoom < 1.5) this.zoomGoal = 1.9;
    },
    walkToZone(id) {
      const z = this.world && this.world.zones.find((x) => x.id === id);
      if (!z || !this.player) return;
      const inside = z.row === 0 ? z.y + z.d - 1 : z.y;
      this.player.walkTo(z.door.x + Math.floor(z.door.w / 2), inside);
      this.follow = true; this.camTarget = null;
      if (this.zoom < 1.5) this.zoomGoal = 1.9;
      this.wake();
    },
    updateHover(e) {
      if (!e || !this.world || !this.view || !this.player) { if (this.hoverTile) { this.hoverTile = null; this.hoverPath = null; this.wake(); } return; }
      const [wx, wy] = this.toWorldPx(e);
      const [gx0, gy0] = gridAt(wx, wy), tx = Math.floor(gx0), ty = Math.floor(gy0);
      const k = `${tx},${ty}`;
      if (k === this.hoverKey) return;
      this.hoverKey = k;
      const goal = tx >= 0 && ty >= 0 && tx < this.world.W && ty < this.world.H ? nearestFree(this.world, tx, ty) : null;
      if (!goal) { this.hoverTile = null; this.hoverPath = null; this.wake(); return; }
      const [sx, sy] = this.player.tile();
      this.hoverTile = { x: goal[0], y: goal[1] };
      const p = findPath(this.world, sx, sy, goal[0], goal[1]);
      this.hoverPath = p && p.length < 60 ? p : null;
      this.wake();
    },
    goToMeetingRoom() {
      const z = this.world && this.world.meetingZone;
      if (!z || !this.player) return;
      this.follow = true; this.wake();
      this.player.walkTo(z.x + 1, z.row === 0 ? z.y + z.d - 1 : z.y);
    },
    // Follow Task borrows the camera only. The player, click target and normal zoom limits stay independent.
    followDesk(id, right = 0, bottom = 0) {
      const old = this.taskCam;
      if (this.offHours) id = null;
      if (!id) {
        if (!old) return;
        this.taskCam = null;
        Object.assign(this, old.saved);
        this.resize();
        this.lastFrame = null;
        this.wake();
        return;
      }
      if (old && old.id === id) {
        if (old.right !== right || old.bottom !== bottom) { Object.assign(old, { right, bottom }); this.wake(); }
        return;
      }
      const saved = old ? old.saved : { zoom: this.zoom, zoomGoal: this.zoomGoal, cam: { ...this.cam }, camTarget: this.camTarget, follow: this.follow, camGoal: this.camGoal };
      this.taskCam = { id, saved, right, bottom, start: performance.now(), from: this.view || this.viewCenter(), zoom: this.zoom, switching: !!old };
      this.zoomGoal = this.camTarget = null;
      this.follow = false;
      this.smooth(1250);
      this.wake();
    },
    deskStatus(status) {
      if (!this.taskCam || this.taskCam.monitor === status) return;
      this.taskCam.monitor = status;
      this.wake();
    },
    deskFrame() {
      const f = this.taskCam, ch = this.chars.get(f.id);
      const seat = this.world.seats[f.id] || ch;
      if (!seat) return this.viewCenter();
      // The person may be working on a portable computer away from their assigned seat.
      const mobile = ch && ch.laptopWork && ch.laptopWork();
      const gx = mobile ? ch.x : seat.x, gy = mobile ? ch.y : seat.y - 0.62;
      const z = elAt(gx, gy) + (mobile ? 0.95 + (ch.sitZ || 0) : 0.94);
      const [x, y] = P(gx, gy, z);
      const w = this.canvas.width / this.dpr - f.right, h = this.canvas.height / this.dpr - f.bottom;
      const scale = clamp(Math.min(w / 218, h / 203), 0.8, this.in3d() ? 2.1 : 4.2) * this.dpr;
      const t = REDUCED ? 1 : clamp((performance.now() - f.start) / 1080, 0, 1);
      const p = t * t * (3 - 2 * t);
      // Pull back between desks so the transfer remains visible across distant rooms.
      const end = scale / this.fitScale;
      const zoom = f.switching ? lerp(f.zoom, end, p) / (1 + Math.sin(Math.PI * p) * 2.4) : lerp(f.zoom, end, p * p);
      this.zoom = Math.max(1, zoom);
      this.scale = this.fitScale * this.zoom;
      if (t < 1) { this.zoomChangedAt = performance.now(); this.camMoving = true; }
      const k = f.switching ? p : 1 - (1 - p) ** 3;
      // The 3D camera projects the actual height above the floor, including raised departments.
      if (this.in3d()) f.aim = { x: gx, y: gy, z, k };
      return { x: lerp(f.from.x, x + f.right * this.dpr / (2 * scale), k), y: lerp(f.from.y, y + f.bottom * this.dpr / (2 * scale), k) };
    },
    focusZone(id) {
      const z = this.world && this.world.zones.find((x) => x.id === id);
      if (!z) { this.camTarget = null; this.follow = false; this.setZoom(1); return; }
      const [cx, cy] = PE(z.x + z.w / 2, z.y + z.d / 2, 0.6);
      this.camTarget = { x: cx, y: cy };
      this.follow = false;
      const span = (z.w + z.d) * HX + 80;
      this.setZoom(clamp((this.canvas.width / (span * this.fitScale)) * 0.9, 1.2, 3));
    },
    setZoom(z) {
      this.zoomGoal = null;
      this.zoom = clamp(z, 1, this.maxZoom());
      if (this.zoom <= 1.01) this.camTarget = null;
      this.zoomChangedAt = performance.now();
      this.resize();
      this.wake();
    },
    zoomBy(f) { this.setZoom(this.zoom * f); },
    // zoom at which the office fills the screen top to bottom (a phone held upright is far taller than the office)
    fillZoom() { const b = this.bounds(); return this.fitScale ? (this.canvas.height / (b.y1 - b.y0)) / this.fitScale : 1; },
    maxZoom() { return Math.max(3.4, this.fillZoom() * 1.4); },

    // deep: what the cache holds (the tower below, the garden round it); bare: without the garden (the 3D floor picture)
    bounds(deep, bare) {
      const w = this.world;
      if (w.ring) { const R = w.ring, s = (R.RO + 0.6) * Math.SQRT2, cy = 2 * R.C * HY; return { x0: -s * HX - 10, x1: s * HX + 10, y0: cy - s * HY - (w.top || WALL_H) * ZU - 18, y1: cy + s * HY + (SLAB + (deep ? TOWER_DEEP + 1 : TOWER)) * ZU + 10 }; }
      const b = { x0: -w.H * HX - 10, x1: w.W * HX + 10, y0: -(w.top || WALL_H) * ZU - 18, y1: (w.W + w.H) * HY + (SLAB + (deep ? TOWER_DEEP + 1 : TOWER)) * ZU + 10 };
      // the garden is painted round the office (the cache covers it); fitting the view still frames the office alone
      if (deep && w.garden && !bare) { const g = gardenBox(w.garden, true); return { x0: Math.min(b.x0, g.x0), x1: Math.max(b.x1, g.x1), y0: Math.min(b.y0, g.y0), y1: Math.max(b.y1, g.y1) }; }
      return b;
    },
    get surround() { return SURROUND; },
    // what is round the building: '' = the tower in the clouds (each look's own base), 'zen' = the Japanese garden
    setSurround(v) {
      const n = v === 'zen' ? 'zen' : '';
      if (n === SURROUND) return;
      SURROUND = n;
      const office = this.scene === 'village' ? this.saved && this.saved.world : this.world;
      if (office) {
        office.garden = gardenFor(office);
        buildItems(office);
        this.worldVer++;
        Object.assign(this, { cache: null, prev: new Map(), lastFrame: null, nightSig: '' });
      }
      this.wake();
    },
    // the 3D view's ground: its extent and a painter for its texture (only the flat ground, no grove)
    groundInfo() { const g = this.world && this.world.garden; return g ? { x0: g.x0, y0: g.y0, x1: g.x1, y1: g.y1, z: GZ, wall: G_WALL, px: gardenBox(g, false) } : null; },
    paintGround(bc) { EL_WORLD = this.world; bc.lineJoin = 'round'; bc.lineCap = 'round'; if (this.world.garden) paintGarden(bc, this.world, this.day, true); },
    resize() {
      if (!this.canvas) return;
      const wrap = this.canvas.parentElement;
      const dpr = Math.min(window.devicePixelRatio || 1, this.q.dpr);
      const cw = wrap.clientWidth, ch = wrap.clientHeight;
      const W = Math.max(1, Math.round(cw * dpr)), H = Math.max(1, Math.round(ch * dpr));
      for (const cv of [this.canvas, this.ui]) {
        if (!cv) continue;
        if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
        cv.style.width = cw + 'px'; cv.style.height = ch + 'px';
      }
      this.dpr = dpr;
      this.lastFrame = null;
      this.nightSig = '';
      if (!this.world) return;
      const b = this.bounds();
      this.fitScale = Math.min(W / (b.x1 - b.x0), H / (b.y1 - b.y0)) * 0.96;
      this.scale = this.fitScale * this.zoom;
    },
    viewCenter() {
      const b = this.bounds();
      if (this.zoom <= 1.01) return { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 };
      const vw = this.canvas.width / this.scale, vh = this.canvas.height / this.scale;
      const cl = (v, lo, hi, span) => (hi - lo <= span ? (lo + hi) / 2 : clamp(v, lo + span * 0.2, hi - span * 0.2));
      return { x: cl(this.cam.x, b.x0, b.x1, vw), y: cl(this.cam.y, b.y0, b.y1, vh) };
    },
    toScreen(px, py) { return [px * this.scale + this.tx, py * this.scale + this.ty]; },
    // a world point (tiles, height) on screen, in device px: through the 3D camera when the 3D view is on
    scr(x, y, z = 0) { if (this.v3 && this.v3.on) return this.v3.project(x, y, z); const [px, py] = P(x, y, z); return [px * this.scale + this.tx, py * this.scale + this.ty]; },
    scrE(x, y, z = 0) { return this.scr(x, y, z + elAt(x, y)); },
    in3d() { return !!(this.v3 && this.v3.on); },
    // the 3D camera coming down behind you while you walk (on unless turned off; remembered)
    follow3d(on) {
      if (on === undefined) { if (this.v3) return this.v3.follow; try { return localStorage.getItem('ao.view3d.follow') !== '0'; } catch { return true; } }
      if (this.v3) this.v3.setFollow(on); else try { localStorage.setItem('ao.view3d.follow', on ? '1' : '0'); } catch { /* this visit only */ }
      return !!on;
    },
    // 2.5D or 3D. The 3D view (office3d.js + three.js) is fetched the first time you switch to it: the 2.5D office never
    // loads or runs any of it, and leaving 3D gives its GPU memory back
    setView(mode, opts = {}) {
      this.viewMode = mode === '3d' ? '3d' : '2.5d';
      if (!this.canvas) return Promise.resolve(false);
      if (this.viewMode === '2.5d') { if (this.v3) this.v3.leave(opts.instant); this.wake(); return Promise.resolve(true); }
      if (!this.v3Loading) {
        const K = { HX, HY, ZU, P, WALL_H, GLASS_H, SLAB, TOWER_DEEP, OBJ_BOX, objRect, withOfficeFinish, elAt: (x, y) => { EL_WORLD = this.world; return elAt(x, y); }, bind: () => { EL_WORLD = this.world; },
          record: (fn) => { const rec = (REC_3D = []); try { fn(); } finally { REC_3D = null; } return rec; },
          drawObject: (c, ob, ctx) => { EL_WORLD = this.world; drawObject(c, ob, ctx); } };
        this.v3Loading = import('/office3d.js').then((m) => (this.v3 = m.createView3D(this, K)));
      }
      // it should be on within a few seconds: if not, say so and send where it got to (data/client-errors.log)
      clearTimeout(this.v3Check);
      this.v3Check = setTimeout(() => {
        if (this.viewMode !== '3d' || this.in3d()) return;
        const st = this.v3 && this.v3.debug ? this.v3.debug() : { loaded: !!this.v3, loading: !!this.v3Loading };
        this.report(new Error('3d not on after 6s: ' + JSON.stringify(st)), '3d-check');
        if (this.onView) this.onView('3d-slow', st);
      }, 6000);
      return this.v3Loading.then((v) => { if (this.viewMode === '3d') v.enter(opts.instant); this.wake(); return true; })
        .catch((e) => { this.v3Loading = null; this.viewMode = '2.5d'; this.report(e, '3d'); if (this.onView) this.onView('2.5d', e); return false; });
    },
    toWorldPx(e) {
      if (this.v3 && this.v3.on) return this.v3.pick(e);
      const r = this.canvas.getBoundingClientRect();
      return [((e.clientX - r.left) * this.dpr - this.tx) / this.scale, ((e.clientY - r.top) * this.dpr - this.ty) / this.scale];
    },
    // Screen-space silhouette, relative to the feet in unscaled sprite units.
    figureHit(ch, dx, dy) {
      const head = ch.sit ? 73 : 88;
      return (dx / 33) ** 2 + ((dy + head) / 36) ** 2 < 1 ||
        (Math.abs(dx) < 22 && dy > -head && dy < 6);
    },
    hitTest(e) {
      if (!this.view) return null;
      const hit = this.toWorldPx(e);
      if (hit.agentId != null) return hit.agentId;
      const [wx, wy] = hit;
      let best = null, bd = 1e9;
      for (const ch of this.chars.values()) {
        if (ch.away) continue;
        const [px, py] = PE(ch.x, ch.y);
        const figure = officeFigure(ch);
        if (figure ? this.figureHit(ch, wx - px, wy - py) : Math.abs(wx - px) < 15 && wy > py - 76 && wy < py + 6) {
          const d = figure ? Math.hypot(wx - px, wy - py + (ch.sit ? 73 : 88)) : Math.abs(wy - (py - 26));
          if (d < bd) { bd = d; best = ch; }
        }
      }
      return best ? best.id : null;
    },
    handleClick(e) {
      if (!this.world || !this.view) return;
      if (this.decorEdit) { this.decorClick(e); return; }
      const web = this.deskWebAt(e);
      if (web && this.onDeskWeb) { this.onDeskWeb(web); return; }
      const id = this.hitTest(e);
      if (id) {
        if (this.onSelect) this.onSelect(id);
        this.walkToAgent(id, () => this.talk(id));
        return;
      }
      const [wx, wy] = this.toWorldPx(e);
      const [gx, gy] = gridAt(wx, wy);
      const tx = Math.floor(gx), ty = Math.floor(gy);
      const lp = this.lapPos();
      if (lp) {
        const [lx, ly] = PE(lp.x, lp.y, lp.z);
        if (Math.abs(wx - lx) < 16 && wy > ly - 22 && wy < ly + 8) {
          const open = () => this.useObject('laptop');
          const spot = nearestFree(this.world, Math.floor(lp.x), Math.floor(lp.y) + 1);
          if (this.objectNear() === 'laptop' || !spot || !this.player.walkTo(spot[0], spot[1], open)) open();
          this.follow = true; this.camTarget = null;
          return;
        }
      }
      if (this.cupClick(wx, wy)) return;
      const seat =this.world.playerSeats.find((st) => Math.hypot(st.x - gx, st.y - gy) < 0.6);
      if (seat && this.seatFree(seat) && this.player.seat !== seat) {
        if (this.sitAt(seat)) { this.follow = true; this.camTarget = null; this.hoverTile = null; this.hoverPath = null; }
        return;
      }
      for (const [kind, o] of this.usables()) {
        if (!o || !hit(objRect(o), { x: wx, y: wy, w: 1, h: 1 })) continue;
        if (kind === 'arcade' || kind === 'pool') this.nearObj = o;
        const spot = nearestFree(this.world, o.x + (o.w > 1 ? 1 : 0), o.y + o.d);
        const open = () => this.useObject(kind);
        if (this.objectNear() === kind || !spot || !this.player.walkTo(spot[0], spot[1], open)) open();
        this.follow = true; this.camTarget = null;
        return;
      }
      if (tx >= 0 && ty >= 0 && tx < this.world.W && ty < this.world.H && this.player && this.player.walkTo(tx, ty)) {
        this.follow = true; this.camTarget = null;
        const g = this.player.path.length ? this.player.path[this.player.path.length - 1] : { x: tx + 0.5, y: ty + 0.5 };
        this.clickMarker = { x: g.x, y: g.y, until: this.t + 0.9 };
        this.hoverTile = null; this.hoverPath = null;
      }
    },

    /* ---------- small talk: two idle agents standing close chat for a few lines ---------- */
    smallTalk() {
      const free = [...this.chars.values()].filter((c) => c.chatty());
      for (let i = 0; i < free.length; i++) for (let j = i + 1; j < free.length; j++) {
        const a = free[i], b = free[j];
        if (Math.hypot(a.x - b.x, a.y - b.y) > 2.6 || Math.random() < 0.4) continue;
        const lines = chatScript(this, a, b);
        a.chatting = b.chatting = true;
        if (!a.sit) a.faceToward(b);
        if (!b.sit) b.faceToward(a);
        const dur = lines.length * 2.7 + 1.5;
        a.timer = Math.max(a.timer, dur); b.timer = Math.max(b.timer, dur);
        (this.chats || (this.chats = [])).push({ a, b, lines, i: 0, next: 0.3 });
        return;
      }
    },
    runChats(dt) {
      this.chats = this.chats.filter((ch) => {
        const ok = this.chars.get(ch.a.id) === ch.a && this.chars.get(ch.b.id) === ch.b && ch.a.mode === 'stand' && ch.b.mode === 'stand' && this.talkingTo !== ch.a.id && this.talkingTo !== ch.b.id;
        if (ok && (ch.next -= dt) <= 0 && ch.i < ch.lines.length) {
          (ch.i % 2 ? ch.b : ch.a).speak(ch.lines[ch.i++], 2.5);
          ch.next = 2.7;
          this.wake();
        }
        if (ok && (ch.i < ch.lines.length || ch.next > 0)) return true;
        for (const c of [ch.a, ch.b]) { c.chatting = false; c.chatCool = c.t + rand(45, 100); }
        return false;
      });
    },

    /* ---------- simulation + render ---------- */
    tick(dt) {
      EL_WORLD = this.world;
      if (!this.world) return;
      if (Math.floor(this.t / 20) !== Math.floor((this.t - dt) / 20)) { this.day = dayState(); this.updateWork(); }
      if (Math.floor(this.t) !== Math.floor(this.t - dt)) this.posSave();
      for (const ch of this.chars.values()) { try { ch.update(dt); } catch (e) { this.report(e, `char ${ch.id}`); } }
      if (this.scene === 'village') for (const [id, ch] of this.chars) if (ch.gone) this.chars.delete(id);
      let moved = false;
      try { moved = !!(this.player && this.player.update(dt, this.keys)); } catch (e) { this.report(e, 'player'); }
      if (moved && !this.taskCam) {
        this.follow = true; this.camTarget = null;
        if (this.zoom < 1.5 && !this.zoomGoal) { this.zoomGoal = 1.9; this.recenter = true; }   // walking at overview scale is hard to see
      }
      if (this.player) this.watchLaptop();
      if (this.zoomGoal) {
        const z = lerp(this.zoom, this.zoomGoal, 1 - Math.pow(0.0004, dt));
        this.zoom = Math.abs(z - this.zoomGoal) < 0.01 ? this.zoomGoal : z;
        if (this.zoom === this.zoomGoal) this.zoomGoal = null;
        this.zoomChangedAt = performance.now();
        this.resize();
      }
      for (const cr of this.critters) cr.update(dt);
      if (this.cups && Math.floor(this.t / 5) !== Math.floor((this.t - dt) / 5)) this.ageCups();
      if (Math.floor(this.t / 3) !== Math.floor((this.t - dt) / 3)) this.smallTalk();
      if (this.chats && this.chats.length) this.runChats(dt);
      if (this.player && this.player.seat && !this.seatFree(this.player.seat)) this.player.standUp();
      let near = null, nd = 1e9;
      if (this.player) for (const ch of this.chars.values()) {
        if (ch.away) continue;
        const d = Math.hypot(ch.x - this.player.x, ch.y - this.player.y);
        if (d < 1.8 && d < nd) { nd = d; near = ch.id; }
      }
      if (near !== this.nearId) { this.nearId = near; if (this.onNear) this.onNear(near); }
      // Tab target moved away while we walked over: follow them
      if (this.chase) {
        if (this.nearId === this.chase.id || this.player.mode === 'walk' && !this.player.path.length) this.chase = this.nearId === this.chase.id ? null : this.chase;
        else if (!this.player.path.length && this.chase.tries-- > 0) this.walkToAgent(this.chase.id);
        else if (!this.player.path.length) this.chase = null;
      }

      let target = null;
      if (this.camTarget) target = this.camTarget;
      else if (this.follow && this.player && this.zoom > 1.01) {
        // Dead zone: the camera only moves once you walk out of the middle of the screen.
        const [px, py] = P(this.player.x, this.player.y, 1);
        const hw = (this.canvas.width / this.scale) * 0.18, hh = (this.canvas.height / this.scale) * 0.16;
        const base = this.camGoal || { x: this.cam.x, y: this.cam.y };
        let gx = base.x, gy = base.y;
        if (px < gx - hw) gx = px + hw; else if (px > gx + hw) gx = px - hw;
        if (py < gy - hh) gy = py + hh; else if (py > gy + hh) gy = py - hh;
        if (this.recenter) { gx = px; gy = py; this.recenter = false; }
        this.camGoal = { x: gx, y: gy };
        target = this.camGoal;
      }
      if (!this.follow || this.camTarget) this.camGoal = null;
      this.camMoving = false;
      if (target) {
        const k = 1 - Math.pow(0.0025, dt);
        const dx = target.x - this.cam.x, dy = target.y - this.cam.y;
        if (Math.abs(dx) * this.scale > 0.4 || Math.abs(dy) * this.scale > 0.4) { this.cam.x += dx * k; this.cam.y += dy * k; this.camMoving = true; }
        else { this.cam.x = target.x; this.cam.y = target.y; }
      }

      if (this.q.fx && Math.floor(this.t * 1.6) !== Math.floor((this.t - dt) * 1.6)) {
        for (const ch of this.chars.values()) {
          const a = ch.agent;
          if (a.status === 'working' && a.current && a.activity === 'type' && (ch.mode === 'desk' || ch.laptopWork())) {
            const [px, py] = ch.mode === 'desk' ? PE(ch.x, ch.y - 0.9, 1.45) : PE(ch.x, ch.y, 1.35 + (ch.sitZ || 0));
            this.particles.push({ amb: true, x: px + rand(-10, 10), y: py, vx: rand(-6, 6), vy: rand(-22, -14), g: 0, life: 1.3, text: pick(['</>', '{ }', ';', '=>', '()', '#']), color: pick(['#7ec8ff', '#ffc845', '#4ee08f', '#ff86b0']), s: 9 });
          }
          if (a.status !== 'working' && ch.mode === 'desk') {
            if (ch.idleSince == null) ch.idleSince = ch.t;
            if (ch.t - ch.idleSince > 120 && Math.random() < 0.6) {
              const [px, py] = PE(ch.x, ch.y, 2.0);
              this.particles.push({ amb: true, x: px + 8, y: py, vx: rand(4, 9), vy: -12, g: 0, life: 1.6, text: 'z', color: '#c4b5ff', s: rand(9, 13) });
            }
          } else ch.idleSince = null;
        }
      }
      if (this.q.fx && Math.floor(this.t * 2) !== Math.floor((this.t - dt) * 2)) {
        for (const o of this.world.objects) if (o.type === 'desk') {
          const a = this.agents.get(o.owner);
          if (a && a.status === 'working' && a.current) { const [px, py] = PE(o.x + 1.78, o.y + 0.72, 0.95); this.particles.push({ amb: true, x: px + rand(-1, 1), y: py, vx: rand(-4, 4), vy: rand(-16, -10), g: 0, life: 1.2, color: 'rgba(255,255,255,.65)', s: 1.6, steam: true }); }
        }
      }
      // new year and loy krathong nights: fireworks over the back of the office
      if (this.fest && FESTS[this.fest].fireworks && this.scene === 'office' && this.q.fx && !REDUCED && this.day && this.day.dark > 0.35 && Math.random() < dt / 4) {
        const [fx, fy] = P(rand(2, this.world.W - 2), -0.5, rand(4.6, 6.2)), col = pick(['#ffc845', '#ff5a7a', '#6cb8ff', '#7dffa8', '#ffffff', '#ff9a5a']);
        for (let i = 0; i < 26; i++) { const a = (i / 26) * Math.PI * 2, v = rand(38, 62); this.particles.push({ amb: true, spark: true, x: fx, y: fy, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 26, life: rand(1, 1.6), color: col, s: rand(1.3, 2.1) }); }
      }
      // sakura petals drifting down from the garden tree
      const tree = this.world.gardenTree;
      if (tree && this.q.fx && !REDUCED && this.scene !== 'village' && Math.random() < dt * 3.2 && this.particles.filter((p) => p.petal).length < 16) {
        const [cx, cy] = PE(tree.x + 1, tree.y + 1, 3.15);
        this.particles.push({ amb: true, petal: true, x: cx + rand(-84, 84), y: cy + rand(-30, 26), vx: rand(3, 12), vy: rand(16, 24), g: 0, life: rand(4.5, 6.5), color: pick(['#ffc6d9', '#ffb3cb', '#ffe1ea', '#ff9fbf']), s: rand(2, 3), ang: rand(0, 6), ph: rand(0, 6) });
      }
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.life -= dt; p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; if (p.rot != null) p.rot += dt * 8;
        if (p.petal) { p.x += Math.sin(this.t * 2.1 + p.ph) * 14 * dt; p.ang += dt * 2.4; }
        if (p.life <= 0) this.particles.splice(i, 1);
      }
      if (this.clickMarker && this.t >= this.clickMarker.until) this.clickMarker = null;

      this.view = this.taskCam ? this.deskFrame() : this.viewCenter();
      this.tx = Math.round(this.canvas.width / 2 - this.view.x * this.scale);
      this.ty = Math.round(this.canvas.height / 2 - this.view.y * this.scale - ((this.inset || 0) * this.dpr) / 2);
      const v3 = this.v3;
      if (v3) v3.pump();            // builds the 3D scene a few ms per frame while it is being made (nothing otherwise)
      this.renderBg();
      if (v3 && v3.on) withOfficeFinish(v3.finish, () => v3.frame());
      else withOfficeFinish(this.office25, () => { this.renderWorld(); this.renderNight(); });
      const u = this.uctx;
      u.setTransform(1, 0, 0, 1, 0, 0);
      u.clearRect(0, 0, this.ui.width, this.ui.height);
      this.drawOverlay(u);
      if (this.mini && !this.mini.hidden && (this.t - (this.miniAt || 0) > 0.12 || !this.miniBase)) { this.miniAt = this.t; this.drawMini(); }
    },

    // Visible world rect in world px
    viewRect() { return { x: -this.tx / this.scale, y: -this.ty / this.scale, w: this.canvas.width / this.scale, h: this.canvas.height / this.scale }; },

    ensureCache() {
      EL_WORLD = this.world;
      const s = this.scale;
      const sig = this.cacheSig();
      const vr = this.viewRect();
      const c = this.cache;
      const zooming = performance.now() - this.zoomChangedAt < 180;
      const b = this.bounds(true);
      if (c && c.sig === sig) {
        // only the part of the view inside the world can be cached: the camera may look past the edge
        // (rooms on the left), and comparing the raw view rebuilt the cache on every frame there
        const v0x = Math.max(vr.x, b.x0), v0y = Math.max(vr.y, b.y0), v1x = Math.min(vr.x + vr.w, b.x1), v1y = Math.min(vr.y + vr.h, b.y1);
        const inside = c.mode === 'full' || (v0x >= c.x0 - 0.5 && v0y >= c.y0 - 0.5 && v1x <= c.x0 + c.w / c.scale + 0.5 && v1y <= c.y0 + c.h / c.scale + 0.5);
        if ((c.scale === s || zooming) && inside) return false;
        if (zooming && c.scale !== s) return false;
      }
      const fullPx = (b.x1 - b.x0) * s * (b.y1 - b.y0) * s;
      const mode = fullPx <= 1.25e7 ? 'full' : 'region';
      let r;
      if (mode === 'full') r = { x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1 };
      else {
        const mx = vr.w * 0.35, my = vr.h * 0.35;
        r = { x0: vr.x - mx, y0: vr.y - my, x1: vr.x + vr.w + mx, y1: vr.y + vr.h + my };
        // walking somewhere far (another room): cover the destination too, so the trip costs one rebuild, not several
        const dest = this.player && this.player.path.length ? this.player.path[this.player.path.length - 1] : null;
        if (dest) {
          const [dx, dy] = PE(dest.x, dest.y);
          const u = { x0: Math.min(r.x0, dx - vr.w / 2 - mx), y0: Math.min(r.y0, dy - vr.h / 2 - my), x1: Math.max(r.x1, dx + vr.w / 2 + mx), y1: Math.max(r.y1, dy + vr.h / 2 + my) };
          if ((u.x1 - u.x0) * s * (u.y1 - u.y0) * s <= 1.4e7) r = u;
        }
        const goal = this.camTarget;
        if (goal) {
          const u = { x0: Math.min(r.x0, goal.x - vr.w / 2 - mx), y0: Math.min(r.y0, goal.y - vr.h / 2 - my), x1: Math.max(r.x1, goal.x + vr.w / 2 + mx), y1: Math.max(r.y1, goal.y + vr.h / 2 + my) };
          if ((u.x1 - u.x0) * s * (u.y1 - u.y0) * s <= 1.4e7) r = u;
        }
        r = { x0: Math.max(b.x0, r.x0), y0: Math.max(b.y0, r.y0), x1: Math.min(b.x1, r.x1), y1: Math.min(b.y1, r.y1) };
      }
      const x0 = Math.floor(r.x0 * s) / s, y0 = Math.floor(r.y0 * s) / s;
      const w = Math.ceil((r.x1 - x0) * s), h = Math.ceil((r.y1 - y0) * s);
      const cache = c && c.base.width === w && c.base.height === h ? c : { base: document.createElement('canvas'), full: document.createElement('canvas') };
      cache.base.width = w; cache.base.height = h; cache.full.width = w; cache.full.height = h;
      Object.assign(cache, { sig, scale: s, x0, y0, w, h, mode, dark: this.day.dark, ver: (c ? c.ver : 0) + 1 });
      const ctx = { office: this, t: 0, dark: this.day.dark };
      const bc = cache.base.getContext('2d');
      bc.setTransform(s, 0, 0, s, -x0 * s, -y0 * s);
      this.paintBase(bc);
      const fc = cache.full.getContext('2d');
      fc.setTransform(1, 0, 0, 1, 0, 0);
      fc.drawImage(cache.base, 0, 0);
      fc.setTransform(s, 0, 0, s, -x0 * s, -y0 * s);
      fc.lineJoin = 'round'; fc.lineCap = 'round';
      const cr = { x: x0, y: y0, w: w / s, h: h / s };
      for (const it of this.world.statics) if (hit(it.rect, cr)) it.draw(fc, ctx);
      this.cache = cache;
      return true;
    },
    // what the cached picture depends on (the sun shafts are baked in)
    cacheSig() { return `${this.worldVer}|${surfaceKey()}|${Math.round(this.day.h * 12)}|${this.weather}|${this.lightsOff ? 1 : 0}|${this.q.fx ? 1 : 0}`; },
    // the floor and everything flat on it, the outer walls, the building below: drawn once (2.5D cache, 3D floor texture)
    paintBase(bc, bare) {
      EL_WORLD = this.world;
      const ctx = { office: this, t: 0, dark: this.day.dark };
      bc.lineJoin = 'round'; bc.lineCap = 'round';
      if (this.world.kind === 'village') { drawIsland(bc, this.world, this.day); drawVillageGround(bc, this.world, this.day); }
      else if (this.world.ring) { drawRingTower(bc, this.world, this.day); drawFloor(bc, this.world, this.day); }
      else {
        if (this.world.garden) { if (!bare) paintGarden(bc, this.world, this.day, false); } else drawTower(bc, this.world, this.day);
        drawSlab(bc, this.world);
        drawOuterWalls(bc, this.world, this.day, 0);
        drawFloor(bc, this.world, this.day);
        if (foundry()) paintFoundryLights(bc, this.world, !this.lightsOff);
      }
      const onLevel = (o, fn) => { const tt = this.world.tiles[o.y] && this.world.tiles[o.y][o.x], e = (tt && tt.el) || 0; if (!e) return fn(); bc.save(); bc.translate(0, -e * ZU); fn(); bc.restore(); };
      for (const o of this.world.objects) if (o.flat) onLevel(o, () => drawObject(bc, o, ctx));
      // contact shadows under furniture
      for (const o of this.world.objects) {
        if (elAt(o.x, o.y)) continue;   // (on another level the shadow would need lifting too; skipped, it is subtle)
        if (o.flat || ['chair', 'stool', 'plant', 'beanbag', 'lamp', 'sign', 'pendant', 'cooler', 'column', 'statue', 'amphora', 'brazier', 'colossus', 'altar', 'cypress', 'olive', 'bougain', 'vpot', 'vlamp', 'vfountain', 'vparasol', 'vmail', 'cafestool', 'vplant', 'elevator', 'homewall', 'vshop', 'xmastree', 'gifts', 'balloons', 'redlantern', 'mandarin', 'oong', 'pumpkin', 'krathong'].includes(o.type)) continue;
        const e = 0.08;
        quad(bc, [o.x - e + 0.1, o.y - e + 0.1, 0], [o.x + o.w + e + 0.12, o.y - e + 0.1, 0], [o.x + o.w + e + 0.12, o.y + o.d + e + 0.12, 0], [o.x - e + 0.1, o.y + o.d + e + 0.12, 0], 'rgba(40,28,40,.10)', null);
        quad(bc, [o.x + 0.02, o.y + 0.02, 0], [o.x + o.w + 0.04, o.y + 0.02, 0], [o.x + o.w + 0.04, o.y + o.d + 0.04, 0], [o.x + 0.02, o.y + o.d + 0.04, 0], 'rgba(40,28,40,.10)', null);
      }
      // sunlight slanting in through the north glass, baked into the cache (drawn per frame it cost real GPU time while walking)
      if (this.world.kind !== 'village' && this.q.fx && !this.lightsOff) {
        const wx = this.weather, sun = (1 - this.day.dark) * (wx === 'mist' ? 0.5 : wx === 'storm' ? 0.08 : 1);
        if (sun > 0.05) drawShafts(bc, this.world, sun, this.day.dusk);
      }
    },

    // world rect -> device pixel aligned world rect
    snap(r, s, tx, ty) {
      const x0 = Math.floor(r.x * s + tx) - 1, y0 = Math.floor(r.y * s + ty) - 1;
      const x1 = Math.ceil((r.x + r.w) * s + tx) + 1, y1 = Math.ceil((r.y + r.h) * s + ty) + 1;
      return { x: (x0 - tx) / s, y: (y0 - ty) / s, w: (x1 - x0) / s, h: (y1 - y0) / s };
    },

    renderWorld() {
      EL_WORLD = this.world;
      const c = this.ctx, s = this.scale;
      const rebuilt = this.ensureCache();
      const cache = this.cache;
      const ctx = { office: this, t: this.t, dark: cache.dark };
      // While the zoom changes, a full redraw every step (all furniture under every person) took 15-70 ms a frame and the
      // zoom animation ran at ~17 fps. Instead: the static world from the cache plus the last finished frame, both scaled;
      // the real redraw happens once the zoom settles.
      const shown = this.shown, CW = this.canvas.width, CH = this.canvas.height;
      if (performance.now() - this.zoomChangedAt < 220 && shown && shown.s !== s && shown.w === CW && shown.h === CH && !rebuilt) {
        if (!this.zoomSnap) {
          const snap = this.zoomSnap = this.zoomSnapCanvas || (this.zoomSnapCanvas = document.createElement('canvas'));
          if (snap.width !== CW || snap.height !== CH) { snap.width = CW; snap.height = CH; }
          const sc = snap.getContext('2d'); sc.setTransform(1, 0, 0, 1, 0, 0); sc.globalCompositeOperation = 'copy'; sc.drawImage(this.canvas, 0, 0); sc.globalCompositeOperation = 'source-over';
        }
        const k = s / shown.s;
        c.setTransform(1, 0, 0, 1, 0, 0);
        c.clearRect(0, 0, CW, CH);
        c.drawImage(cache.full, cache.x0 * s + this.tx, cache.y0 * s + this.ty, (cache.w / cache.scale) * s, (cache.h / cache.scale) * s);
        c.drawImage(this.zoomSnap, this.tx - shown.tx * k, this.ty - shown.ty * k, CW * k, CH * k);
        this.lastFrame = null;                       // the next real frame redraws everything
        return;
      }
      this.zoomSnap = null;

      const items = this.collectItems(ctx, false);
      this.drawn = { items, ctx };   // for frontOf
      // Camera only slid (same zoom, same cache)? Shift the pixels we already have and redraw the edges.
      // Keep the HUD, hit coordinates and Three.js texture cache at native
      // resolution. Only the 2.5D world paints on the coarser sprite grid.
      const step = foundry() ? Math.max(1, Math.min(Math.round(s * 3.1), Math.round(2 * this.dpr))) : 1;
      const finish = foundry() ? 'saturate(1.32) contrast(1.12)' : '';
      if (this.canvas.style.filter !== finish) this.canvas.style.filter = finish;
      const frameSig = `${s},${CW},${CH},${cache.ver},${step},${localDesign25}`;
      if (step === 1) {
        this.spriteLayer = null;
        return this.renderWorldRest(c, s, cache, ctx, rebuilt, items, frameSig, this.tx, this.ty);
      }
      const layer = this.spriteLayer || (this.spriteLayer = document.createElement('canvas'));
      const w = Math.ceil(CW / step), h = Math.ceil(CH / step);
      if (layer.width !== w || layer.height !== h) { layer.width = w; layer.height = h; }
      const changed = this.renderWorldRest(layer.getContext('2d'), s / step, cache, ctx, rebuilt, items, frameSig, Math.round(this.tx / step), Math.round(this.ty / step));
      if (!changed) return;
      c.save(); c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalCompositeOperation = 'copy'; c.imageSmoothingEnabled = false;
      c.drawImage(layer, 0, 0, w * step, h * step);
      c.restore();
    },
    // people, animated furniture, cups, your laptop (and in 2.5D particles and the click marker), each with its depth key,
    // its rect in world px, a state that changes when it must be redrawn, and for 3D where it stands (at) or its object (o)
    collectItems(ctx, three) {
      const items = [];
      const key = this.world.keyOf;
      const actors = [...[...this.chars.values()].filter((c) => !c.away), ...this.critters];
      if (this.player) actors.push(this.player);
      for (const a of actors) {
        if (a.agent) a.ring = this.selected === a.id ? '#ffffff' : null;
        const tx = clamp(Math.floor(a.x), 0, this.world.W - 1), ty = clamp(Math.floor(a.y), 0, this.world.H - 1);
        const [px, py] = PE(a.x, a.y);
        const wide = a.holdsCue() ? 18 : a.running && a.mode === 'walk' ? 12 : a.look && a.look.art ? 8 : 0;
        const mor = a.morphAt && a.morphAt() >= 0;
        const figure = officeFigure(a);
        const styled = actorDesign25(a);
        const lift = figure ? 68 : styled ? 20 : a.look && a.look.art ? 8 : 0;
        const halfWidth = (figure ? 46 : styled ? 28 : 20) + wide;
        const lie = a.lying && a.lying();
        const rect = lie ? { x: px - 56, y: py - 96, w: 112, h: 112 }
          : mor ? { x: px - 38, y: py - 104, w: 76, h: 116 }
          : { x: px - halfWidth, y: py - 84 - lift, w: halfWidth * 2, h: 96 + wide / 2 + lift };
        items.push({ id: a.id, actor: true, figure: figure && a.agent ? a : null, at: [a.x, a.y, elAt(a.x, a.y)],
          key: key(tx, ty, 5 + (a.x + a.y - tx - ty) / 4), rect, state: a.stateKey(this.q), draw: (cc) => a.draw(cc) });
      }
      this.world.dyns.forEach((d, i) => items.push({ id: 'd' + i, key: d.key, rect: d.rect, state: d.state(ctx), draw: d.draw, o: d.o, sliced: d.sliced, el: d.el }));
      for (const cp of this.scene === 'village' ? [] : this.cups || []) {
        const sp = this.cupPos(cp);
        if (!sp) continue;
        const [px, py] = PE(sp.x, sp.y, sp.z);
        items.push({ id: 'cup' + cp.id, at: [sp.x, sp.y, sp.z + elAt(sp.x, sp.y)], key: key(cp.o.ax, cp.o.ay, 2.4 + cp.slot * 0.01), rect: { x: px - 8, y: py - 13, w: 16, h: 17 }, state: `${cp.kind}${cp.full}`, draw: (cc) => drawCup(cc, px, py, cp.kind, cp.full) });
      }
      const lp = this.lapPos();
      if (lp) {
        const [px, py] = PE(lp.x, lp.y, lp.z), o = this.laptop.o, open = this.laptopOpen;
        items.push({ id: 'mylaptop', at: [lp.x, lp.y, lp.z + elAt(lp.x, lp.y)], key: key(o.ax, o.ay, 2.35), rect: { x: px - 26, y: py - 34, w: 52, h: 46 }, state: `${surfKey(o)}${open}${lp.face}`, draw: (cc) => { const e = elAt(lp.x, lp.y); cc.save(); cc.translate(0, -e * ZU); drawMyLaptop(cc, lp, open); cc.restore(); } });
      }
      if (three) return items;   // the 3D view draws particles and the click marker over the scene (drawOverlay)
      for (const p of this.particles) {
        if (!p.id) p.id = this.particleId = (this.particleId || 0) + 1;
        const rect = p.text ? { x: p.x - 3, y: p.y - p.s - 3, w: p.s * 2.4 + 6, h: p.s + 7 } : { x: p.x - 7, y: p.y - 8, w: 14, h: 15 };
        items.push({ id: 'pt' + p.id, key: Infinity, rect, state: `${p.x.toFixed(1)},${p.y.toFixed(1)},${p.life.toFixed(2)}`, draw: (cc) => this.drawParticle(cc, p) });
      }
      if (this.clickMarker) {
        const [mx, my] = PE(this.clickMarker.x, this.clickMarker.y);
        items.push({ id: 'marker', key: -1, rect: { x: mx - 26, y: my - 14, w: 52, h: 28 }, state: this.t, draw: (cc) => this.drawMarker(cc) });
      }
      return items;
    },

    renderWorldRest(c, s, cache, ctx, rebuilt, items, frameSig, tx, ty) {
      const last = this.lastFrame;
      const dirty = [], strips = [], fullItems = [];
      const W = c.canvas.width, H = c.canvas.height;
      let full = rebuilt || !last || last.sig !== frameSig;
      if (!full && (last.tx !== tx || last.ty !== ty)) {
        const dx = tx - last.tx, dy = ty - last.ty;
        if (Math.abs(dx) >= W || Math.abs(dy) >= H) full = true;
        else {
          c.setTransform(1, 0, 0, 1, 0, 0);
          c.globalCompositeOperation = 'copy';
          c.drawImage(c.canvas, dx, dy);
          c.globalCompositeOperation = 'source-over';
          const strip = (x0, y0, x1, y1) => strips.push({ x: (x0 - tx) / s, y: (y0 - ty) / s, w: (x1 - x0) / s, h: (y1 - y0) / s });
          if (dx > 0) strip(0, 0, dx + 2, H); else if (dx < 0) strip(W + dx - 2, 0, W, H);
          if (dy > 0) strip(0, 0, W, dy + 2); else if (dy < 0) strip(0, H + dy - 2, W, H);
        }
      }
      this.lastFrame = { sig: frameSig, tx, ty };
      const vis = { x: -tx / s, y: -ty / s, w: W / s, h: H / s };
      const seen = new Set();
      for (const it of items) {
        seen.add(it.id);
        const p = this.prev.get(it.id);
        if (full) fullItems.push(it);
        else if (!p || p.state !== it.state || !sameRect(p.rect, it.rect)) { dirty.push(it.rect); if (p && !sameRect(p.rect, it.rect)) dirty.push(p.rect); }
        this.prev.set(it.id, { state: it.state, rect: it.rect });
      }
      for (const [id, p] of this.prev) if (!seen.has(id)) { dirty.push(p.rect); this.prev.delete(id); }
      if (strips.length) for (const it of items) if (strips.some((r) => hit(it.rect, r))) dirty.push(it.rect);

      c.setTransform(1, 0, 0, 1, 0, 0);
      if (full) {
        c.clearRect(0, 0, W, H);
        c.drawImage(cache.full, cache.x0 * s + tx, cache.y0 * s + ty, (cache.w / cache.scale) * s, (cache.h / cache.scale) * s);
        const direct = [];
        for (const it of fullItems) {
          if (!hit(it.rect, vis)) continue;
          if (this.world.statics.some((st) => st.key > it.key && hit(st.rect, it.rect))) dirty.push(it.rect); else direct.push(it);
        }
        if (direct.length) {
          direct.sort((a, b) => a.key - b.key);
          c.setTransform(s, 0, 0, s, tx, ty); c.lineJoin = 'round'; c.lineCap = 'round';
          for (const it of direct) { const r = this.snap(it.rect, s, tx, ty); c.save(); c.beginPath(); c.rect(r.x, r.y, r.w, r.h); c.clip(); it.draw(c, ctx); c.restore(); }   // clipped like the rect redraw: whatever spills past the rect would never be erased
          c.setTransform(1, 0, 0, 1, 0, 0);
        }
      }
      this.shown = { s: this.scale, tx: this.tx, ty: this.ty, w: this.canvas.width, h: this.canvas.height };
      if (!dirty.length && !strips.length) return full;
      c.setTransform(s, 0, 0, s, tx, ty);
      c.lineJoin = 'round'; c.lineCap = 'round';
      for (const raw of strips) {
        const r = this.snap(raw, s, tx, ty), cs = cache.scale;
        c.clearRect(r.x, r.y, r.w, r.h);
        c.drawImage(cache.full, (r.x - cache.x0) * cs, (r.y - cache.y0) * cs, r.w * cs, r.h * cs, r.x, r.y, r.w, r.h);
      }
      for (const raw of dirty) {
        if (!hit(raw, vis)) continue;
        const r = this.snap(raw, s, tx, ty);
        c.save();
        c.beginPath(); c.rect(r.x, r.y, r.w, r.h); c.clip();
        c.clearRect(r.x, r.y, r.w, r.h);
        const cs = cache.scale;
        const sx = (r.x - cache.x0) * cs, sy = (r.y - cache.y0) * cs;
        c.drawImage(cache.base, sx, sy, r.w * cs, r.h * cs, r.x, r.y, r.w, r.h);
        const list = [];
        for (const st of this.world.statics) if (hit(st.rect, r)) list.push(st);
        for (const it of items) if (hit(it.rect, r)) list.push(it);
        list.sort((a, b) => a.key - b.key);
        for (const it of list) it.draw(c, ctx);
        c.restore();
      }
      this.drawnVer = this.worldVer;   // the page fades in once this matches after load
      return true;
    },

    /* ---------- minimap ---------- */
    miniMap() {
      const cw = this.mini.clientWidth || 220, ch = this.mini.clientHeight || 140;
      const w = this.world, pad = 10;
      const x0 = -w.H * HX, x1 = w.W * HX, y0 = 0, y1 = (w.W + w.H) * HY;
      const s = Math.min((cw - pad * 2) / (x1 - x0), (ch - pad * 2) / (y1 - y0));
      const ox = (cw - (x1 - x0) * s) / 2 - x0 * s, oy = (ch - (y1 - y0) * s) / 2 - y0 * s;
      return { cw, ch, s, ox, oy };
    },
    drawMini() {
      const m = this.mini;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const map = this.miniMap();
      const W = Math.round(map.cw * dpr), H = Math.round(map.ch * dpr);
      if (m.width !== W || m.height !== H || this.miniVer !== this.worldVer) {
        m.width = W; m.height = H; this.miniVer = this.worldVer;
        const b = document.createElement('canvas'); b.width = W; b.height = H;
        const g = b.getContext('2d');
        g.setTransform(dpr * map.s, 0, 0, dpr * map.s, dpr * map.ox, dpr * map.oy);
        const w = this.world;
        if (w.ring) {
          const R = w.ring, ring = (r, a1 = 0, a2 = 360, n = 48) => { const out = []; for (let i = 0; i <= n; i++) { const a = rad(a1 + ((a2 - a1) * i) / n); out.push(P(R.C + r * Math.cos(a), R.C + r * Math.sin(a))); } return out; };
          poly(g, ring(R.RO + 0.4), '#d9d2c4', null);
          for (const z of R.order) poly(g, [...ring(R.RO, z.ang - R.step / 2, z.ang + R.step / 2, 8), ...ring(R.IN, z.ang + R.step / 2, z.ang - R.step / 2, 8)], rgba(z.color, 0.75), 'rgba(16,27,49,.55)', 2 / map.s);
          poly(g, ring(RING.STEPS[2][0]), rgba('#6aa85c', 0.8), 'rgba(16,27,49,.4)', 1 / map.s);
          for (const z of R.order) { const [dx, dy] = P(z.gap.x, z.gap.y); g.fillStyle = '#ffffff'; g.beginPath(); g.arc(dx, dy, 2.2 / map.s, 0, Math.PI * 2); g.fill(); }
        } else {
        poly(g, [P(0, 0), P(w.W, 0), P(w.W, w.H), P(0, w.H)], '#d9d2c4', null);
        for (const z of w.zones) poly(g, [P(z.x, z.y), P(z.x + z.w, z.y), P(z.x + z.w, z.y + z.d), P(z.x, z.y + z.d)], rgba(z.color, 0.75), 'rgba(16,27,49,.55)', 2 / map.s);
        for (const z of w.zones) { const [dx, dy] = P(z.door.x + z.door.w / 2, z.door.y); g.fillStyle = '#ffffff'; g.beginPath(); g.arc(dx, dy, 2.2 / map.s, 0, Math.PI * 2); g.fill(); }
        }
        this.miniBase = b;
      }
      const c = m.getContext('2d');
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.clearRect(0, 0, W, H);
      c.drawImage(this.miniBase, 0, 0);
      c.setTransform(dpr * map.s, 0, 0, dpr * map.s, dpr * map.ox, dpr * map.oy);
      const r = 3.2 / map.s;
      if (this.meeting && this.world.meetingZone) {
        const z = this.world.meetingZone;
        poly(c, [P(z.x, z.y), P(z.x + z.w, z.y), P(z.x + z.w, z.y + z.d), P(z.x, z.y + z.d)], `rgba(255,71,87,${0.25 + Math.abs(Math.sin(this.t * 3)) * 0.25})`, null);
      }
      if (this.zoom > 1.01) {
        const v = this.viewRect();
        c.strokeStyle = 'rgba(255,255,255,.85)'; c.lineWidth = 1.5 / map.s;
        c.strokeRect(v.x, v.y, v.w, v.h);
      }
      for (const ch of this.chars.values()) {
        if (ch.away) continue;
        const a = ch.agent;
        const [x, y] = PE(ch.x, ch.y);
        c.fillStyle = a.meeting ? '#a48bff' : a.status === 'working' ? '#2ec4b6' : a.status === 'error' ? '#ff5a5f' : '#ffffff';
        c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
        c.strokeStyle = 'rgba(16,27,49,.8)'; c.lineWidth = 1 / map.s; c.stroke();
      }
      const cat = this.cat();
      if (cat) { const [x, y] = P(cat.x, cat.y); c.fillStyle = '#f2a65a'; c.beginPath(); c.arc(x, y, r * 0.7, 0, Math.PI * 2); c.fill(); }
      if (this.player) {
        const [x, y] = P(this.player.x, this.player.y);
        c.fillStyle = '#ffc845'; c.beginPath(); c.arc(x, y, r * 1.35, 0, Math.PI * 2); c.fill();
        c.strokeStyle = '#ffffff'; c.lineWidth = 1.6 / map.s; c.stroke();
      }
    },
    miniClick(e) {
      if (!this.world || !this.player) return;
      const map = this.miniMap();
      const rect = this.mini.getBoundingClientRect();
      const wx = (e.clientX - rect.left - map.ox) / map.s, wy = (e.clientY - rect.top - map.oy) / map.s;
      const [gx0, gy0] = gridAt(wx, wy), tx = Math.floor(gx0), ty = Math.floor(gy0);
      if (this.player.walkTo(clamp(tx, 0, this.world.W - 1), clamp(ty, 0, this.world.H - 1))) {
        this.follow = true; this.camTarget = null;
        if (this.zoom < 1.5) this.zoomGoal = 1.9;
        const g = this.player.path[this.player.path.length - 1];
        if (g) this.clickMarker = { x: g.x, y: g.y, until: this.t + 0.9 };
      }
      this.wake();
    },

    drawParticle(c, p) {
      c.fillStyle = p.color;
      if (p.text) { c.globalAlpha = clamp(p.life, 0, 1); c.font = `600 ${p.s}px ${DISPLAY}`; c.textAlign = 'left'; c.textBaseline = 'alphabetic'; c.fillText(p.text, p.x, p.y); c.globalAlpha = 1; }
      else if (p.petal) { c.globalAlpha = clamp(p.life, 0, 1); c.save(); c.translate(p.x, p.y); c.rotate(p.ang); c.scale(1, 0.45 + 0.4 * Math.abs(Math.sin(p.ang))); c.beginPath(); c.ellipse(0, 0, p.s, p.s * 0.62, 0, 0, Math.PI * 2); c.fill(); c.restore(); c.globalAlpha = 1; }
      else if (p.spark) { c.globalAlpha = clamp(p.life, 0, 1); c.beginPath(); c.arc(p.x, p.y, p.s, 0, Math.PI * 2); c.fill(); c.globalAlpha = 1; }
      else if (p.steam) { c.globalAlpha = clamp(p.life, 0, 1) * 0.8; c.beginPath(); c.arc(p.x, p.y, p.s * (1.6 - p.life * 0.4), 0, Math.PI * 2); c.fill(); c.globalAlpha = 1; }
      else { c.save(); c.translate(p.x, p.y); c.rotate(p.rot || 0); c.fillRect(-p.s / 2, -p.s, p.s, p.s * 2); c.restore(); }
    },
    drawMarker(c) {
      const k = clamp((this.clickMarker.until - this.t) / 0.9, 0, 1);
      const [mx, my] = PE(this.clickMarker.x, this.clickMarker.y);
      c.strokeStyle = `rgba(255,200,69,${k})`; c.lineWidth = 2;
      c.beginPath(); c.ellipse(mx, my, 16 * (1.3 - k * 0.3), 8 * (1.3 - k * 0.3), 0, 0, Math.PI * 2); c.stroke();
    },

    // Night lighting: low-resolution layers, recomputed only when something they depend on changes.
    // Sky and the city far below, behind the office. Fixed to the screen, so it only redraws on resize or as the hour moves.
    renderBg() {
      const wrap = this.canvas.parentElement;
      const res = Math.min(window.devicePixelRatio || 1, 1);
      const W = Math.max(1, Math.round(wrap.clientWidth * res)), H = Math.max(1, Math.round(wrap.clientHeight * res));
      const wx = this.weatherMode === 'auto' ? this.day.wx : this.weatherMode;
      const style = this.scene !== 'office' ? null : this.in3d() ? this.v3.finish : this.office25;
      const sig = `${W}x${H}|${LOOK_ID}|${style}|${this.scene}|${!!this.world?.garden}|${Math.round(this.day.h * 12)}|${wx}`;
      if (sig === this.bgSig) return;
      this.bgSig = sig;
      if (this.bg.width !== W || this.bg.height !== H) { this.bg.width = W; this.bg.height = H; }
      // a painted sky has its own rays and mist: the CSS rays, mist and motes over it go (they animate all the time,
      // so the page never rests; the huge rotating, masked ray layer was a steady GPU cost)
      const painted = withOfficeFinish(style, () => drawBackdrop(this.bg.getContext('2d'), W, H, this.day, wx));
      this.sky.classList.toggle('painted', painted === true);
      this.skyWeather(wx);
    },

    /* ---------- weather over the heavens: drifting mist, sun rays, gold motes and Zeus's lightning ---------- */
    // All of it is CSS-animated (transforms and opacity only), so it costs no canvas redraws.
    mountSky() {
      const fx = document.createElement('div');
      fx.className = 'sky-fx';
      const r = seeded('motes');
      let motes = '';
      for (let i = 0; i < 16; i++) motes += `<i style="left:${(r() * 100).toFixed(1)}%;top:${(25 + r() * 65).toFixed(1)}%;animation-delay:-${(r() * 24).toFixed(1)}s;animation-duration:${(14 + r() * 12).toFixed(1)}s"></i>`;
      fx.innerHTML = `<div class="sky-rays"></div><div class="sky-mist far"></div><div class="sky-mist near"></div><canvas class="sky-bolt"></canvas><div class="sky-flash"></div><div class="sky-motes">${motes}</div>`;
      this.bg.after(fx);
      Object.assign(this, { sky: fx, bolt: fx.querySelector('.sky-bolt'), weatherMode: 'auto', weather: 'clear', mistSig: '', boltTimer: null });
      // a picture arriving changes the sky, and the windows and floors baked into the static cache
      // pictures arriving one after another are taken in one go (each one rebuilt the static cache at start)
      const repaint = () => {
        clearTimeout(this.artTimer);
        this.artTimer = setTimeout(() => {
          this.bgSig = '';
          if (!this.world) return;
          this.renderBg();
          Object.assign(this, { cache: null, prev: new Map(), lastFrame: null });
          this.wake();
        }, 150);
      };
      ART.onload = repaint;
      PHOTO.subs.add(repaint);   // a face picture arrived: draw the people again
      this.reloadArt = () => loadArtList().then(repaint);
      this.reloadArt();
    },
    setWeather(mode) {
      this.weatherMode = ['clear', 'mist', 'storm'].includes(mode) ? mode : 'auto';
      this.bgSig = '';
      if (this.world) this.renderBg();
    },
    skyWeather(wx) {
      const fx = this.sky, day = this.day;
      this.weather = wx;
      fx.dataset.wx = wx;
      fx.classList.toggle('still', !this.q.fx);
      const set = (k, v) => fx.style.setProperty(k, typeof v === 'number' ? v.toFixed(2) : v);
      set('--ray', (1 - day.dark) * (wx === 'clear' ? 1 : wx === 'mist' ? 0.55 : 0.1));
      set('--mist', (wx === 'mist' ? 0.95 : wx === 'storm' ? 0.7 : 0.45) * (1 - day.dark * 0.4));
      set('--motes', wx === 'storm' ? 0.15 : 0.9 - day.dark * 0.3);
      set('--mote', day.dark > 0.5 ? '#c4d2ff' : '#ffe08a');
      const tone = cloudTone(day, wx === 'storm' ? 0.55 : 0);
      if (tone.base + tone.hi !== this.mistSig) {
        this.mistSig = tone.base + tone.hi;
        const url = `url(${mistImage(tone)})`;
        fx.querySelectorAll('.sky-mist').forEach((el) => { el.style.backgroundImage = url; });
      }
      // no strobing lightning for people who asked for reduced motion
      // the film grade follows the hour and the weather: golden by day, orange at dusk, a faint blue moon leak at night
      const g = this.grade;
      if (g) {
        const night = day.dark > 0.5, dusk = day.dusk * (1 - day.dark);
        const sun = (1 - day.dark) * (wx === 'clear' ? 1 : wx === 'mist' ? 0.55 : 0.12);
        const gset = (k, v) => g.style.setProperty(k, typeof v === 'number' ? v.toFixed(2) : v);
        gset('--leak', night ? 0.3 : sun * (0.75 + dusk * 0.4));
        gset('--leak-col', night ? '160,185,255' : dusk > 0.4 ? '255,165,105' : '255,236,190');
        gset('--tone', 0.32 + dusk * 0.25);
        gset('--warm', dusk > 0.4 ? '#ff9a5a' : '#ffe0a8');
        gset('--cool', night ? '#1c2a66' : '#36589e');
        gset('--vig', 0.26 + day.dark * 0.22 + (wx === 'storm' ? 0.15 : 0));
        gset('--dust', night ? 0 : sun * 0.85);
        g.classList.toggle('still', !this.q.fx);
      }
      const storm = wx === 'storm' && this.q.fx;
      if (!storm) { clearTimeout(this.boltTimer); this.boltTimer = null; }
      else if (!this.boltTimer) {
        const next = () => { this.boltTimer = setTimeout(() => { if (!document.hidden) this.strike(); next(); }, rand(5000, 16000)); };
        next();
      }
    },
    strike() {
      const fx = this.sky, cv = this.bolt, W = fx.clientWidth, H = fx.clientHeight;
      if (!W || !H) return;
      if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
      const c = cv.getContext('2d');
      c.clearRect(0, 0, W, H);
      Object.assign(c, { strokeStyle: '#f4f7ff', shadowColor: '#9ab8ff', shadowBlur: 14, lineCap: 'round', lineJoin: 'round' });
      const fork = (x, y, len, ang, w, depth) => {
        c.lineWidth = w; c.beginPath(); c.moveTo(x, y);
        while (len > 0) {
          const step = rand(8, 22);
          ang = clamp(ang + rand(-0.5, 0.5), 0.6, Math.PI - 0.6);
          x += Math.cos(ang) * step; y += Math.sin(ang) * step; len -= step;
          c.lineTo(x, y);
          if (depth < 2 && Math.random() < 0.1) { c.stroke(); fork(x, y, len * 0.5, ang + rand(-0.9, 0.9), w * 0.5, depth + 1); c.lineWidth = w; c.beginPath(); c.moveTo(x, y); }
        }
        c.stroke();
      };
      fork(rand(W * 0.05, W * 0.95), rand(H * 0.02, H * 0.12), rand(H * 0.3, H * 0.5), Math.PI / 2 + rand(-0.3, 0.3), 2.4, 0);
      fx.classList.remove('strike'); void fx.offsetWidth; fx.classList.add('strike');
      clearTimeout(this.strikeEnd);
      this.strikeEnd = setTimeout(() => { fx.classList.remove('strike'); c.clearRect(0, 0, W, H); }, 900);
    },

    // office hours and the light switch: a switch holds until the next start or end of the day
    updateWork() {
      const w = workHours();
      const changed = this.offHours !== w.off || (w.off && this.officeClock !== w.time);
      this.officeClock = w.time;
      if (this.lightOverride === undefined) { try { this.lightOverride = JSON.parse(localStorage.getItem('ao.lights')) || null; } catch { this.lightOverride = null; } }
      const ov = this.lightOverride && this.lightOverride.until > Date.now() ? this.lightOverride : null;
      this.offHours = w.off;
      const lo = ov ? !!ov.off : w.off;
      if (lo !== this.lightsOff) { this.lightsOff = lo; this.nightSig = null; if (this.world) this.wake(); }
      if (changed) this.onWorkHours?.();
    },
    toggleLights() {
      this.lightOverride = { off: !this.lightsOff, until: workHours().nextAt };
      try { localStorage.setItem('ao.lights', JSON.stringify(this.lightOverride)); } catch { /* ignore */ }
      this.updateWork();
      return !this.lightsOff;
    },
    // Preserve the work schedule and switch, but leave enough ambient
    // moonlight for the player to navigate the atrium after hours.
    nightOpacity(lightsOff, dark) {
      return (foundry() ? (lightsOff ? 0.33 : 0.09) : (lightsOff ? 0.66 : 0.45)) * dark;
    },
    renderNight() {
      const lightsOff = !!this.lightsOff && this.scene !== 'village';
      const dark = lightsOff ? Math.max(this.day.dark, 0.8) : this.day.dark;
      const res = this.q.night;
      const W = Math.max(1, Math.round(this.canvas.width * res)), H = Math.max(1, Math.round(this.canvas.height * res));
      const on = dark > 0.02 ? this.world.lights.filter((L) => {
        if (lightsOff && !LIT_WHEN_OFF.has(L.kind)) return false;
        if (L.kind === 'monitor') { const a = this.agents.get(L.owner); return a && ((a.status === 'working' && a.current) || deskWebOf(a)); }
        if (L.kind === 'tv' && L.r > 2.1) return !!(this.meeting && this.meeting.status === 'live');
        if (L.kind === 'ci') return !!(this.ci && /pass|fail|running/.test(this.ci.status));
        return true;
      }) : [];
      const sig = `${this.worldVer},${surfaceKey()},${lightsOff ? 'off' : 'on'},${this.tx},${this.ty},${this.scale},${W},${H},${Math.round(dark * 60)},${on.length},${on.map((L) => L.owner || '').join('')},${this.ci ? this.ci.status : ''}`;
      if (sig === this.nightSig) return;
      this.nightSig = sig;
      // the coloured glow of lamps and screens is added into this same layer: a separate full-screen canvas with
      // mix-blend-mode: screen had the GPU blend the whole screen again every frame (~10-30% of an Intel Arc laptop)
      const d = this.dctx;
      if (this.dark.width !== W || this.dark.height !== H) { this.dark.width = W; this.dark.height = H; }
      d.setTransform(1, 0, 0, 1, 0, 0);
      d.clearRect(0, 0, W, H);
      if (dark <= 0.02) return;
      const glows = [];
      d.fillStyle = `rgba(16,18,52,${this.nightOpacity(lightsOff, dark)})`;
      d.fillRect(0, 0, W, H);
      d.globalCompositeOperation = 'destination-out';
      for (const L of on) {
        const [px, py] = PE(L.x, L.y, L.z || 0);
        const sx = (px * this.scale + this.tx) * res, sy = (py * this.scale + this.ty) * res;
        const r = L.r * HX * 1.2 * this.scale * res;
        if (sx < -r || sy < -r || sx > W + r || sy > H + r) continue;
        const gr = d.createRadialGradient(sx, sy, 0, sx, sy, r);
        gr.addColorStop(0, `rgba(0,0,0,${L.kind === 'ceiling' ? 0.7 : 0.9})`);
        gr.addColorStop(1, 'rgba(0,0,0,0)');
        d.fillStyle = gr;
        d.fillRect(sx - r, sy - r, r * 2, r * 2);
        if (L.kind === 'ceiling' || !this.q.fx) continue;
        const col = L.col || (L.kind === 'ci' ? (this.ci.status === 'fail' ? '255,80,95' : this.ci.status === 'running' ? '255,195,70' : '80,230,140') : L.kind === 'monitor' ? '90,170,255' : L.kind === 'rack' ? '80,230,150' : L.kind === 'arcade' ? '200,110,255' : L.kind === 'vending' ? '120,220,255' : L.kind === 'aqua' ? '90,200,255' : L.kind === 'tv' ? '120,160,255' : L.kind === 'holo' ? '90,215,255' : L.kind === 'fairy' ? '255,214,110' : '255,186,110');
        const gl = d.createRadialGradient(sx, sy, 0, sx, sy, r * 0.75);
        gl.addColorStop(0, `rgba(${col},${0.2 * dark})`);
        gl.addColorStop(1, `rgba(${col},0)`);
        glows.push([gl, sx - r, sy - r, r * 2]);
      }
      d.globalCompositeOperation = 'lighter';
      for (const [gl, x, y, w] of glows) { d.fillStyle = gl; d.fillRect(x, y, w, w); }
      d.globalCompositeOperation = 'source-over';
    },

    drawOverlay(c) {
      if (this.taskCam) return; // the follow panel replaces bubbles and name tags over the monitors
      const s = this.scale / this.dpr;
      const k = this.dpr * clamp(0.75 + s * 0.22, 0.85, 1.35);
      const compact = s < 0.85;

      // where you are about to walk (hover) and where you are walking (click)
      const dot = (x, y, r, col) => { const [sx, sy] = this.scrE(x, y); c.fillStyle = col; c.beginPath(); c.ellipse(sx, sy, r * 1.6, r * 0.8, 0, 0, Math.PI * 2); c.fill(); };
      const tileOutline = (tx, ty, col, fill) => {
        const e = elAt(tx + 0.5, ty + 0.5);
        const pts = [[tx + 0.08, ty + 0.08], [tx + 0.92, ty + 0.08], [tx + 0.92, ty + 0.92], [tx + 0.08, ty + 0.92]].map(([x, y]) => this.scr(x, y, e));
        c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath();
        if (fill) { c.fillStyle = fill; c.fill(); }
        c.strokeStyle = col; c.lineWidth = 2 * this.dpr; c.stroke();
      };
      if (this.in3d()) this.v3.drawFx(c);
      if (this.decorEdit && this.scene === 'office') this.drawDecorOverlay(c, tileOutline);
      else if (this.player && this.player.path.length) {
        this.player.path.forEach((p, i) => { if (i % 1 === 0) dot(p.x, p.y, 2.2 * k, `rgba(255,200,69,${0.85 - Math.min(0.6, i * 0.04)})`); });
      } else if (this.hoverPath && this.hoverTile && !this.hover) {
        this.hoverPath.forEach((p, i) => dot(p.x, p.y, 1.8 * k, `rgba(255,255,255,${0.55 - Math.min(0.4, i * 0.025)})`));
        tileOutline(this.hoverTile.x, this.hoverTile.y, 'rgba(255,200,69,.85)', 'rgba(255,200,69,.14)');
      }

      // zone labels (when zoomed out; up close the signs over the doors do this job)
      for (const z of this.world.zones) {
        // The larger seated figures occupy the old department label anchor.
        const labelZ = foundryActors() && z.kind === 'dept' && CHAR_STYLE === 'film' ? 2.15 : 0;
        const [sx, sy] = this.scrE(z.x + 0.35, z.y + 0.35, labelZ);
        const live = z.meetingRoom && this.meeting;
        if (!compact && !live && s > 1.05) continue;
        const label = live ? `${z.name}  ${this.meeting.status === 'live' ? '● กำลังประชุม' : '● กำลังรวมตัว'}` : z.name;
        c.font = `500 ${Math.round(11.5 * k)}px ${DISPLAY}`;
        const tw = c.measureText(label).width;
        const h = 22 * k, pad = 9 * k;
        const x0 = sx - 4 * k, y0 = sy - h - 2 * k;
        c.fillStyle = 'rgba(14,24,44,.78)';
        rr(c, x0, y0, tw + pad * 2 + 10 * k, h, h / 2); c.fill();
        c.fillStyle = z.color || '#ffffff';
        c.beginPath(); c.arc(x0 + pad + 2 * k, y0 + h / 2, 3.5 * k, 0, Math.PI * 2); c.fill();
        c.fillStyle = live ? (this.meeting.status === 'live' && Math.floor(this.t * 2) % 2 ? '#ff8f95' : '#ffd6d6') : '#eef3ff';
        c.textBaseline = 'middle';
        c.fillText(label, x0 + pad + 10 * k, y0 + h / 2 + 1 * k);
      }

      const actors = [...this.chars.values()].filter((c) => !c.away);
      if (this.player) actors.push(this.player);
      for (const cr of this.critters) if (cr.npc || (cr.say && cr.t < cr.say.until)) actors.push(cr);
      actors.sort((a, b) => a.x + a.y - (b.x + b.y));
      for (const a of actors) {
        const [sx, sy] = this.scrE(a.x, a.y);
        if (!a.agent && !a.isPlayer) { this.drawBubble(c, a, sx, sy - 22 * k, k, false); continue; }
        const show = a.npc ? !!this.player && Math.hypot(a.x - this.player.x, a.y - this.player.y) < 3.2 : !compact || a.isPlayer || this.selected === a.id || this.hover === a.id || this.nearId === a.id;
        if (show) this.drawTag(c, a, sx, sy, k);
        this.drawBubble(c, a, sx, sy, k, compact);
      }

      const objKind = !this.nearId && this.objectNear();
      const seatHere = !this.nearId && this.seatNear();
      if (this.voice && this.player) this.drawVoice(c, k);
      else if (seatHere) {
        const [sx, sy] = this.scr(seatHere.x, seatHere.y, 1.3);
        const lt = !this.player.holding && this.lapTarget();   // your notebook on this table: sit, then E opens it
        this.keyPrompt(c, sx, sy, lt && lt.act === 'take' ? [['E', seatHere.lie ? 'นอน' : 'นั่ง'], ['G', 'หยิบโน้ตบุ๊ก']] : [['E', seatHere.lie ? 'นอน' : 'นั่ง']], k);
      }
      else if (objKind === 'laptop') {
        const sp = this.lapPos();
        const [sx, sy] = this.scr(sp.x, sp.y, sp.z + 0.7);
        this.keyPrompt(c, sx, sy, this.player.holding ? [['E', 'เปิดโน้ตบุ๊ก']] : [['E', 'เปิดโน้ตบุ๊ก'], ['G', 'หยิบไปด้วย']], k);
      }
      else if (objKind) {
        const o = objKind === 'arcade' || objKind === 'pool' ? this.nearObj : { inbox: this.world.bossDesk, ci: this.world.ciTower, cost: this.world.costBoard, airules: this.world.aiBoard, calendar: this.world.wallCal, guide: this.world.guideShelf, codemap: this.world.codeTable, lift: this.world.lift, hometv: this.world.homeTv, shop: this.world.shop, lights: this.world.lightPanel, news: this.world.newsBoard }[objKind];
        const rv = this.review || {};
        const label = { inbox: rv.review ? `ตรวจงาน (${rv.review})` : 'ถาดงานรอตรวจ', ci: 'ดูผลเทสต์', cost: 'ดูค่าใช้จ่ายและโควตา', airules: 'อ่านกฎ AI · ค่าใช้จ่าย', calendar: 'ดูปฏิทิน', guide: 'คู่มือโปรเจกต์', codemap: 'ศูนย์กลางระบบ', lift: this.scene === 'village' ? 'ขึ้นลิฟต์กลับออฟฟิศ' : 'ลิฟต์ · เลือกชั้น (โปรเจกต์)', hometv: 'ดูสถานะทีม', shop: this.scene === 'village' ? 'ร้านเฮอร์มีส · plugin และ skill' : 'ขอพรซุส · ร้าน plugin', lights: this.lightsOff ? 'เปิดไฟออฟฟิศ' : 'ปิดไฟออฟฟิศ', news: this.news && this.news.unseen ? 'อ่านข่าวเช้า (ใหม่)' : 'อ่านข่าวเช้า', arcade: 'เล่นเกม Bug Snake 🕹️', pool: 'เล่นพูล 🎱 แข่งกับทีม' }[objKind];
        const [sx, sy] = this.scrE(o.x + o.w / 2, o.y + o.d / 2, objKind === 'ci' || objKind === 'lift' ? 2.6 : objKind === 'codemap' ? 4.4 : objKind === 'shop' ? (this.scene === 'village' ? 3.3 : 2.3) : objKind === 'news' ? 2.5 : objKind === 'arcade' ? 2.3 : 1.9);
        this.keyPrompt(c, sx, sy, [['E', label]], k);
      }
      if (this.world.codeTable && this.codemap) this.drawHoloTags(c, k);
      if (this.music && this.music.title) this.drawSpeakerTags(c, k);
      const cupHint = !seatHere && !objKind && this.cupTarget();
      if (cupHint && !this.voice) {
        const [sx, sy] = this.scr(...cupHint.at);
        this.keyPrompt(c, sx, sy, [['G', cupHint.label]], k);
      }
      const lapHint = !cupHint && !seatHere && !objKind && !this.voice && this.laptop.carried && this.player.mode !== 'walk' && this.lapTarget();
      if (lapHint) {
        const [sx, sy] = this.scr(...lapHint.at);
        this.keyPrompt(c, sx, sy, [['G', lapHint.label]], k);
      }
      if (!cupHint && !this.voice && !seatHere && !objKind && !this.nearId && this.petNear()) {
        const cat = this.cat();
        const [sx, sy] = this.scr(cat.x, cat.y, 1.1);
        c.font = `600 ${Math.round(12 * k)}px ${DISPLAY}`;
        const label = 'ลูบแมว';
        const h = 26 * k, kw = 20 * k, w = kw + c.measureText(label).width + 18 * k;
        const x0 = sx - w / 2, y0 = sy - h - 8 * k;
        c.fillStyle = 'rgba(14,24,44,.92)'; rr(c, x0, y0, w, h, h / 2); c.fill();
        c.fillStyle = '#ffc845'; rr(c, x0 + 4 * k, y0 + 4 * k, kw, h - 8 * k, (h - 8 * k) / 2); c.fill();
        c.textBaseline = 'middle';
        c.fillStyle = '#2a1f05'; c.textAlign = 'center'; c.fillText('E', x0 + 4 * k + kw / 2, y0 + h / 2 + 1 * k);
        c.fillStyle = '#fff'; c.textAlign = 'left'; c.fillText(label, x0 + kw + 10 * k, y0 + h / 2 + 1 * k);
      }
      else if (this.nearId && this.talkingTo !== this.nearId) {
        const ch = this.chars.get(this.nearId);
        if (ch) {
          const [sx, sy] = this.scrE(ch.x, ch.y, officeFigure(ch) ? 4.2 : ch.seatedHigh() ? 2.8 : 2.45);
          const bob = REDUCED ? 0 : Math.sin(this.t * 5) * 2 * k;
          const keys = this.voiceHint ? [['E', 'คุย'], ['V', 'กดค้างพูด']] : [['E', 'คุย']];
          if (liveDiff(ch.agent) && this.onDiff) keys.push(['F', `ดูที่แก้ +${ch.agent.lastChange.add} −${ch.agent.lastChange.del}`]);
          c.font = `600 ${Math.round(12 * k)}px ${DISPLAY}`;
          const h = 26 * k, kw = 20 * k, gap = 10 * k;
          const parts = keys.map(([key, label]) => ({ key, label, w: kw + 7 * k + c.measureText(label).width }));
          const w = parts.reduce((a, p) => a + p.w, 0) + gap * (parts.length - 1) + 14 * k;
          const x0 = sx - w / 2, y0 = sy - h - 30 * k + bob;
          c.fillStyle = 'rgba(14,24,44,.92)'; rr(c, x0, y0, w, h, h / 2); c.fill();
          let x = x0 + 4 * k;
          for (const p of parts) {
            c.fillStyle = p.key === 'V' ? '#ff6b81' : p.key === 'F' ? '#7ee0a5' : '#ffc845'; rr(c, x, y0 + 4 * k, kw, h - 8 * k, (h - 8 * k) / 2); c.fill();
            c.fillStyle = '#2a1f05'; c.textAlign = 'center'; c.fillText(p.key, x + kw / 2, y0 + h / 2 + 1 * k);
            c.fillStyle = '#fff'; c.textAlign = 'left'; c.fillText(p.label, x + kw + 6 * k, y0 + h / 2 + 1 * k);
            x += p.w + gap;
          }
        }
      }
      c.textAlign = 'left';
    },

    // the song over each speaker you put down (the label layer: nothing in the room covers or cuts it)
    drawSpeakerTags(c, k) {
      const m = this.music, play = !!m.playing;
      const label = clip(`${m.title}${m.artist ? ' · ' + m.artist : ''}`, 34);
      // one plate, on the speaker nearest you (several close together would stack their plates)
      const p = this.player;
      let o = null, best = Infinity;
      for (const q of this.world.objects) if (q.type === 'speaker') { const d = p ? Math.hypot(q.x + 0.5 - p.x, q.y + 0.5 - p.y) : 0; if (d < best) { best = d; o = q; } }
      if (o) {
        const [sx, sy] = this.scrE(o.x + 0.5, o.y + 0.5, 2.05);
        if (sx < -120 || sy < -30 || sx > this.ui.width + 120 || sy > this.ui.height + 30) return;
        c.font = `600 ${Math.round(11 * k)}px ${DISPLAY}`;
        const txt = (play ? '♪ ' : '❚❚ ') + label;
        const w = c.measureText(txt).width + 18 * k, hh = 20 * k;
        c.fillStyle = play ? 'rgba(11,19,37,.88)' : 'rgba(11,19,37,.66)'; rr(c, sx - w / 2, sy - hh, w, hh, hh / 2); c.fill();
        c.strokeStyle = play ? 'rgba(255,200,69,.6)' : 'rgba(255,255,255,.16)'; c.lineWidth = 1.2 * k; rr(c, sx - w / 2, sy - hh, w, hh, hh / 2); c.stroke();
        c.fillStyle = play ? '#ffd166' : '#a3afc8'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(txt, sx, sy - hh / 2 + 0.5 * k);
        c.textAlign = 'left';
      }
    },
    drawHoloTags(c, k) {
      const o = this.world.codeTable;
      if (!o || this.scene === 'village') return;
      const top = 0.78 + (2 * globeGeo(o).R + 16 * (o.w / 3)) / ZU;
      holoFocus(this).slice(0, 3).forEach((h, n) => {
        const [sx, sy] = this.scrE(o.x + o.w / 2, o.y + o.d / 2, top + 0.45 + n * 0.62);
        if (sx < -80 || sy < -30 || sx > this.ui.width + 80 || sy > this.ui.height + 30) return;
        const label = `${h.edit ? '✎' : '👁'} ${h.name || ''} · ${h.file.split('/').pop()}`;
        c.font = `600 ${Math.round(11 * k)}px ${DISPLAY}`;
        const w = c.measureText(label).width + 16 * k, hh = 20 * k;
        c.fillStyle = 'rgba(8,20,36,.86)'; rr(c, sx - w / 2, sy - hh, w, hh, hh / 2); c.fill();
        c.strokeStyle = h.color; c.lineWidth = 1.5 * k; rr(c, sx - w / 2, sy - hh, w, hh, hh / 2); c.stroke();
        c.fillStyle = '#e8f6ff'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(label, sx, sy - hh / 2 + 0.5 * k);
      });
    },
    keyPrompt(c, sx, sy, keys, k) {
      c.font = `600 ${Math.round(12 * k)}px ${DISPLAY}`;
      const h = 26 * k, kw = 20 * k, gap = 10 * k;
      const parts = keys.map(([key, label]) => ({ key, label, w: kw + 7 * k + c.measureText(label).width }));
      const w = parts.reduce((a, p) => a + p.w, 0) + gap * (parts.length - 1) + 14 * k;
      const x0 = sx - w / 2, y0 = sy - h - 8 * k + (REDUCED ? 0 : Math.sin(this.t * 5) * 2 * k);
      c.fillStyle = 'rgba(14,24,44,.92)'; rr(c, x0, y0, w, h, h / 2); c.fill();
      c.textBaseline = 'middle';
      let x = x0 + 4 * k;
      for (const p of parts) {
        c.fillStyle = '#ffc845'; rr(c, x, y0 + 4 * k, kw, h - 8 * k, (h - 8 * k) / 2); c.fill();
        c.fillStyle = '#2a1f05'; c.textAlign = 'center'; c.fillText(p.key, x + kw / 2, y0 + h / 2 + 1 * k);
        c.fillStyle = '#fff'; c.textAlign = 'left'; c.fillText(p.label, x + kw + 6 * k, y0 + h / 2 + 1 * k);
        x += p.w + gap;
      }
    },

    // What you are saying, above your own character, while the mic is open.
    drawVoice(c, k) {
      const [sx, sy] = this.scrE(this.player.x, this.player.y, officeFigure(this.player) ? 4 : 2.05);
      let text = this.voice.text || 'กำลังฟัง…';
      if (text.length > 46) text = '…' + text.slice(-45);
      c.font = `500 ${Math.round(12.5 * k)}px ${TEXT}`;
      const tw = c.measureText(text).width;
      const h = 30 * k, pad = 12 * k, dot = 10 * k;
      const w = pad * 2 + dot + 8 * k + tw;
      const x0 = sx - w / 2, y0 = sy - h - 10 * k;
      c.shadowColor = 'rgba(10,15,35,.3)'; c.shadowBlur = 8 * k;
      c.fillStyle = '#ffffff'; rr(c, x0, y0, w, h, h / 2); c.fill();
      c.shadowColor = 'transparent';
      c.beginPath(); c.moveTo(sx - 6 * k, y0 + h - 1); c.lineTo(sx, y0 + h + 7 * k); c.lineTo(sx + 6 * k, y0 + h - 1); c.fill();
      const pulse = REDUCED ? 1 : 0.65 + Math.abs(Math.sin(this.t * 4)) * 0.35;
      c.fillStyle = `rgba(255,71,87,${pulse})`;
      c.beginPath(); c.arc(x0 + pad + dot / 2, y0 + h / 2, dot / 2, 0, Math.PI * 2); c.fill();
      c.fillStyle = this.voice.text ? '#1b2238' : '#7a849c';
      c.textBaseline = 'middle';
      c.fillText(text, x0 + pad + dot + 8 * k, y0 + h / 2 + 1 * k);
    },
    setVoice(v) { this.voice = v; this.wake(); },

    drawTag(c, a, sx, sy, k) {
      const ag = a.agent;
      const sel = this.selected === a.id;
      c.font = `500 ${Math.round(11.5 * k)}px ${DISPLAY}`;
      const name = a.isPlayer ? a.name : a.name;
      const wsp = !a.isPlayer && ag.ws;
      const role = a.isPlayer ? 'คุณ' : wsp ? wsp.name : (ag.role || '').split(/\s+/).slice(0, 2).join(' ');
      const nw = c.measureText(name).width;
      c.font = `400 ${Math.round(9.5 * k)}px ${TEXT}`;
      const rw = role ? c.measureText(role).width + (wsp ? 17 : 6) * k : 0;
      const h = 20 * k, pad = 8 * k, dot = 7 * k;
      const w = pad * 2 + dot + 5 * k + nw + rw;
      const x0 = sx - w / 2, y0 = sy + 9 * k;
      c.fillStyle = 'rgba(10,14,28,.28)';
      rr(c, x0, y0 + 1.6 * k, w, h, 7 * k); c.fill();
      c.fillStyle = a.isPlayer ? '#ffc845' : 'rgba(255,255,255,.97)';
      rr(c, x0, y0, w, h, 7 * k); c.fill();
      if (sel && !a.isPlayer) { c.strokeStyle = '#ffc845'; c.lineWidth = 2 * k; c.stroke(); }
      else { c.strokeStyle = 'rgba(20,24,40,.18)'; c.lineWidth = 1; c.stroke(); }
      const st = a.isPlayer ? '#2a1f05' : ag.meeting ? '#8a6cff' : ag.status === 'working' ? '#14b8a6' : ag.status === 'error' ? '#ef4444' : '#94a0b8';
      c.fillStyle = st;
      c.beginPath(); c.arc(x0 + pad + dot / 2, y0 + h / 2, dot / 2, 0, Math.PI * 2); c.fill();
      const ink = '#161b2e';
      c.textBaseline = 'middle';
      c.fillStyle = ink;
      c.font = `500 ${Math.round(11.5 * k)}px ${DISPLAY}`;
      c.fillText(name, x0 + pad + dot + 5 * k, y0 + h / 2 + 1 * k);
      if (role) {
        let rx = x0 + pad + dot + 5 * k + nw + 6 * k;
        if (wsp) { c.fillStyle = `hsl(${wsp.hue} 62% 52%)`; rr(c, rx, y0 + h / 2 - 4.5 * k, 9 * k, 9 * k, 2.5 * k); c.fill(); rx += 12 * k; }
        c.font = `${wsp ? 500 : 400} ${Math.round(9.5 * k)}px ${TEXT}`;
        c.fillStyle = wsp ? `hsl(${wsp.hue} 60% 30%)` : 'rgba(22,27,46,.55)';
        c.fillText(role, rx, y0 + h / 2 + 1 * k);
      }
    },

    drawBubble(c, a, sx, sy, k, compact) {
      const ag = a.agent;
      let icon = null, text = null;
      if (this.voice && this.voice.to === a.id) { icon = '👂'; text = 'กำลังฟัง'; }
      else if (a.say && a.t >= a.say.from && a.t < a.say.until) { text = a.say.text; if (/^\p{Extended_Pictographic}/u.test(text) && text.length <= 3) { icon = text; text = null; } }
      else if (ag) {
        const speaking = this.meeting && this.meeting.status === 'live' && this.meeting.speaker === a.id;
        if (speaking) { icon = '💬'; text = 'กำลังพูด…'; }
        else if (ag.status === 'working') { icon = ACT_ICON[ag.activity] || '💭'; text = ag.activityText || ACT_TEXT[ag.activity] || 'กำลังทำงาน'; }
        else if (ag.status === 'error') { icon = '⚠️'; text = 'งานล่าสุดไม่สำเร็จ'; }
        else if (a.t < a.doneUntil) { icon = '✅'; text = 'เสร็จแล้ว'; }
      }
      const alert = ag && (ag.status === 'error' || (this.flags[a.id] || 0) > 0);
      if (!icon && !text && !alert) return;
      if (compact && text && !a.say) text = null;
      if (text && text.length > 26) text = text.slice(0, 25) + '…';
      const height = officeFigure(a) ? (a.sit ? 3.45 : 3.95) : a.seatedHigh() ? 2.45 : 2.2;
      const [, hy] = PE(a.x, a.y, height);
      const top = this.in3d() ? this.scrE(a.x, a.y, height)[1] : (hy - PE(a.x, a.y)[1]) * this.scale + sy;
      c.textBaseline = 'middle';
      c.font = `500 ${Math.round(11 * k)}px ${TEXT}`;
      const tw = text ? c.measureText(text).width : 0;
      const ic = icon ? 15 * k : 0;
      const h = 24 * k, pad = 8 * k;
      if (icon || text) {
        const w = pad * 2 + ic + (text ? tw + (icon ? 5 * k : 0) : 0);
        const x0 = sx - w / 2, y0 = top - h - 6 * k;
        c.shadowColor = 'rgba(10,15,35,.25)'; c.shadowBlur = 6 * k; c.shadowOffsetY = 2 * k;
        c.fillStyle = '#ffffff'; rr(c, x0, y0, w, h, 8 * k); c.fill();
        c.shadowColor = 'transparent';
        c.beginPath(); c.moveTo(sx - 5 * k, y0 + h - 0.5); c.lineTo(sx, y0 + h + 6 * k); c.lineTo(sx + 5 * k, y0 + h - 0.5); c.fill();
        let x = x0 + pad;
        const prog = ag && ag.status === 'working' && this.progress[a.id];
        if (prog && prog.total) {
          const cx = x0 - 13 * k, cy = y0 + h / 2, r = 9 * k;
          c.fillStyle = '#ffffff'; c.beginPath(); c.arc(cx, cy, r + 3 * k, 0, Math.PI * 2); c.fill();
          c.strokeStyle = '#e3e8f2'; c.lineWidth = 3 * k; c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.stroke();
          c.strokeStyle = '#2ec4b6'; c.beginPath(); c.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * prog.done) / prog.total); c.stroke();
          c.fillStyle = '#26304a'; c.font = `600 ${Math.round(8.5 * k)}px ${DISPLAY}`; c.textAlign = 'center';
          c.fillText(`${prog.done}/${prog.total}`, cx, cy + 0.5 * k); c.textAlign = 'left';
        }
        if (icon) { c.font = `${Math.round(12 * k)}px ${EMOJI}`; c.fillStyle = '#000'; c.fillText(icon, x, y0 + h / 2 + 1 * k); x += ic + (text ? 5 * k : 0); }
        if (text) { c.font = `500 ${Math.round(11 * k)}px ${TEXT}`; c.fillStyle = '#26304a'; c.fillText(text, x, y0 + h / 2 + 1 * k); }
        if (alert) this.alertDot(c, x0 + w - 2 * k, y0 + 2 * k, k);
      } else if (alert) this.alertDot(c, sx + 10 * k, top - 14 * k, k);
    },
    alertDot(c, x, y, k) {
      const r = 8 * k;
      c.fillStyle = '#ff4757'; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
      c.strokeStyle = '#fff'; c.lineWidth = 2 * k; c.stroke();
      c.fillStyle = '#fff'; c.font = `700 ${Math.round(11 * k)}px ${DISPLAY}`; c.textAlign = 'center'; c.fillText('!', x, y + 1 * k); c.textAlign = 'left';
    },

    animalFur: ANIMAL_FUR,
    get charStyle() { return CHAR_STYLE; },
    get character25() { return localDesign25; },
    setCharacter25(id) {
      const next = design25(id) ? id : 'original';
      if (next === localDesign25) return;
      localDesign25 = next;
      this.wake();
    },
    previewCharacter25(canvas, id) {
      const look = { skin: '#f2c9a3', hair: '#452936', shirt: '#edaa39', hairStyle: 'bun', outfit: 'blazer', acc: 'none' };
      const design = design25(id);
      const figure = !!design || (this.look === 'foundry' && CHAR_STYLE === 'film');
      const c = canvas.getContext('2d');
      c.clearRect(0, 0, canvas.width, canvas.height);
      c.save();
      const k = canvas.height / (figure ? 155 : 98);
      c.translate(canvas.width / 2, canvas.height * 0.92);
      c.scale(k, k);
      drawPerson(c, 0, 0, look, 'E', 'stand', 0, { design, figure, pixel: true, robot: false, still: true, seed: 1 });
      c.restore();
    },
    get look() { return LOOK_ID; },
    get office25() { return localOffice25 || (LOOK_ID === 'foundry' ? 'pixel' : 'original'); },
    setOffice25(id) {
      const next = id === 'pixel' || id === 'original' ? id : null;
      if (localOffice25 === next) return;
      localOffice25 = next;
      if (!this.in3d()) {
        this.shown = this.zoomSnap = this.lastFrame = null;
        this.wake();
      }
    },
    get office3d() { return localOffice3d || (LOOK_ID === 'foundry' ? 'warm' : 'original'); },
    setOffice3d(id) {
      const next = id === 'warm' || id === 'original' ? id : null;
      if (localOffice3d === next) return;
      localOffice3d = next;
      if (this.viewMode === '3d') this.wake();
    },
    previewOffice(canvas, id, three = false) {
      const warm = id === 'pixel' || id === 'warm';
      withOfficeFinish(id, () => {
        const c = canvas.getContext('2d');
        c.save();
        const width = three ? 266 : 224;
        c.setTransform(canvas.width / width, 0, 0, canvas.height / (three ? 164 : 126), canvas.width / 2, canvas.height * (three ? 0.63 : 0.7));
        c.lineJoin = c.lineCap = 'round';
        for (let y = -6; y < 5; y++) for (let x = -6; x < 5; x++) drawPlanks(c, x, y, LOOK ? LOOK.oak : OAK);
        if (three) {
          const wall = { edges: new Set() };
          for (let i = -2; i < 3; i++) {
            drawGlass(c, -2, i, 'W', wall);
            drawGlass(c, i, -2, 'N', wall);
          }
        }
        if (warm) lightPool(c, 21, 1, 106, 57, '#ffbb60', 0.55);
        drawPlant(c, -1.6, 0.7, 0, 0);
        floorShadow(c, -0.95, -0.4, 1.9, 0.8);
        drawDesk(c, { x: -1, y: -0.5, owner: 'preview', mug: '#f7ca75' }, { pc: 'dual' }, 0, 0, warm);
        drawChair(c, { cx: 0, cy: 1, face: 'N' }, true);
        drawPlant(c, 1.7, -0.65, 1, 0);
        c.restore();
      }, true);
    },
    // the finish of the whole building: 'classic' keeps the painted art and the marble-and-cloud look
    setLook(v) { const n = LOOKS[v] ? v : 'classic'; if (n === LOOK_ID) return; LOOK_ID = n; LOOK = LOOKS[n] || null; if (this.world) { this.renderBg(); this.lastFrame = null; } this.wake(); },
    // today's news for the board: { titles, unseen, loading, sig }
    setNews(n) { this.news = n; this.wake(); },
    get robot() { return ROBOT; },
    // everyone changes into a robot or back: one after another, a light each (none when animate is off or motion is reduced)
    setRobot(on, animate = true) {
      on = !!on;
      if (on === ROBOT) return;
      ROBOT = on;
      let last = 0;
      for (const a of [...(this.chars ? this.chars.values() : []), this.player]) {
        if (!a) continue;
        if (!animate || REDUCED || a.away) { a.morph = null; continue; }
        const d = Math.random() * 0.8;
        a.morph = { t0: a.t + d, to: on };
        last = Math.max(last, d);
      }
      if (this.saved) for (const a of this.saved.chars.values()) a.morph = null;
      this.morphUntil = performance.now() + (last + MORPH_DUR) * 1000 + 150;
      this.wake();
    },
    setCharStyle(v) { const n = STYLES.includes(v) ? v : 'normal'; if (n === CHAR_STYLE) return; CHAR_STYLE = n; this.wake(); },
    // run fn with another character style for a moment (previews), then put the office's back
    withStyle(style, fn) {
      const was = CHAR_STYLE, bot = ROBOT;
      if (STYLES.includes(style)) { CHAR_STYLE = style; ROBOT = false; }   // the dressing room dresses the person
      try { return fn(); } finally { CHAR_STYLE = was; ROBOT = bot; }
    },
    // a face picture (look.photo) finished loading: redraw what was drawn without it (avatars, the dressing room)
    onFace(cb) { PHOTO.subs.add(cb); },
    // the whole body, standing (the dressing room): dir S faces you, N shows the back
    figure(look, w = 240, h = 420, { dir = 'S', style } = {}) {
      return this.withStyle(style, () => {
        const cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        const c = cv.getContext('2d');
        const k = h / 86;
        c.setTransform(k, 0, 0, k, w / 2, h - 6 * k);
        c.lineJoin = 'round'; c.lineCap = 'round';
        drawPerson(c, 0, 0, look, dir, 'stand', 0, { seed: 1, still: true });
        return cv.toDataURL();
      });
    },
    // Draw a separate seated portrait. The office actor stays on its normal route to the lift.
    drawHomeWorker(canvas, agent, typing) {
      const c = canvas.getContext('2d');
      const person = { agent, look: agent.look };
      const design = actorDesign25(person);
      const scale = 4.25 / (design ? design.height * designScale25(false) : 1);
      c.clearRect(0, 0, canvas.width, canvas.height);
      c.save();
      c.translate(canvas.width / 2, canvas.height - 58);
      c.scale(scale * 2, scale * 2);
      drawPerson(c, 0, 0, agent.look, 'N', 'sit', REDUCED ? 0 : performance.now() / 1000,
        { design, seed: hash(agent.id), homeDesk: true, typing, noShadow: true, still: REDUCED });
      c.restore();
    },
    avatar(look, size = 72, style) {
      if (style) return this.withStyle(style, () => this.avatar(look, size));
      const cv = document.createElement('canvas');
      cv.width = size; cv.height = size;
      const c = cv.getContext('2d');
      const s = size / 40;
      // head and shoulders: the head centre sits 52 units (x1.14) above the feet; an animal's bigger, higher head (and ears) a little further out
      // chibi: a lower, much bigger head, so the frame sits lower and further out
      // formal: a smaller head on a taller body, so the frame sits higher and closer in
      // anime: a person even for an animal look (its ears on top), on a taller body, so the frame sits a little higher and out
      const anime = CHAR_STYLE === 'anime';
      const an = look.animal && ANIMAL[look.animal] && !anime, chibi = CHAR_STYLE === 'chibi', formal = CHAR_STYLE === 'formal' && !an, film = CHAR_STYLE === 'film' && !an;
      const z = chibi ? 1.08 : an ? 1.18 : formal ? 1.6 : anime ? 1.36 : film ? 1.24 : 1.55;
      c.setTransform(s * z, 0, 0, s * z, 20 * s, (chibi ? 23 : an ? 25 : anime ? 23 : film ? 21 : 21) * s);
      c.lineJoin = 'round'; c.lineCap = 'round';
      drawPerson(c, 0, (chibi ? 44 : an ? 55 : formal ? 52.5 : anime ? 56.5 : film ? 50 : 52) * 1.14, look, 'E', 'stand', 0, { seed: 1, still: true });
      return cv.toDataURL();
    },
    // waist up, facing you: the big picture beside the dialogue box when you talk to someone in the office
    portrait(look, w = 240, h = 300, style) {
      if (style) return this.withStyle(style, () => this.portrait(look, w, h));
      const cv = document.createElement('canvas');
      cv.width = w; cv.height = h;
      const c = cv.getContext('2d');
      const chibi = CHAR_STYLE === 'chibi', formal = CHAR_STYLE === 'formal', anime = CHAR_STYLE === 'anime', film = CHAR_STYLE === 'film';
      const k = h / (chibi ? 58 : formal ? 42 : anime ? 44 : film ? 50 : 47);
      c.setTransform(k, 0, 0, k, w / 2, h + (chibi ? 14 : formal ? 31 : anime ? 35 : film ? 25 : 27) * k);
      c.lineJoin = 'round'; c.lineCap = 'round';
      drawPerson(c, 0, 0, look, 'S', 'stand', 0, { seed: 1, still: true });
      return cv.toDataURL();
    },
    drawAvatar(canvas, look) {
      const img = new Image();
      img.onload = () => { const c = canvas.getContext('2d'); c.clearRect(0, 0, canvas.width, canvas.height); c.drawImage(img, 0, 0, canvas.width, canvas.height); };
      img.src = this.avatar(look, Math.max(canvas.width, canvas.height));
    },
  };

  const ACT_ICON = { type: '⌨️', read: '📖', run: '⚙️', think: '💭', delegate: '📨', plan: '📝', talk: '💬', ask: '✋' };
  const ACT_TEXT = { type: 'กำลังเขียนโค้ด', read: 'กำลังอ่านไฟล์', run: 'กำลังรันคำสั่ง', think: 'กำลังคิด', delegate: 'กำลังแบ่งงาน', plan: 'กำลังวางแผน', talk: 'กำลังพูด', ask: 'รอหัวหน้าอนุญาต' };
  function isTyping(e) { const t = e.target; return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable); }

  /* ================= scenery drawing ================= */

  // The office is the top floor of a glass skyscraper rising out of the cloud sea: a curtain wall of sky-blue glass
  // that mirrors the painted sky, silver mullions and floor bands, a few blinds by day and warm windows at night.
  // Each face is drawn in its own (along-the-wall, height) space, z up.
  /* ================= office looks: the same building and layout in four finishes (config.office.look) =================
     Everything here is painted once into the static cache or the backdrop, so a look costs nothing per frame. */
  const LOOKS = {
    canopy: {
      oak: ['#c9a77c', '#c2a074', '#cfae84', '#bd9a6e', '#c6a478', '#b8956a'], walnut: ['#6f4a32', '#684429', '#78513a', '#5f3e28', '#6b4630'], plank: 'rgba(70,44,22,.3)',
      stone: { base: ['#e8e0d2', '#e3dacb'], speck: ['#b9ad9b', '#8d8375', '#cc8a60', '#f8f3e8', '#6a7570'], seam: 'rgba(120,104,84,.2)' },
      face: { back: '#b89369', left: '#a27f58', top: '#e6cda8', line: 'rgba(60,38,20,.35)', slat: 'rgba(64,40,22,.32)' },
      mull: { c: '#94734c', w: 0.055, hi: 'rgba(255,232,196,.5)' }, header: '#b08c62', sill: '#8d6c48',
      rail: { glass: 'rgba(196,224,226,.14)', foot: '#8d6c48', top: '#c79a56', post: '#94734c', edge: 'rgba(70,46,24,.4)', hi: 'rgba(255,240,205,.65)', ivy: true },
      desk: { base: '#c69a6c', top: '#d9b78c', south: '#b88f63', east: '#a27c52', hi: 'rgba(255,240,215,.55)', leg: '#2a2c32' }, chair: { base: '#36465a', top: '#465a72', south: '#2f3e50', east: '#273443' },
      leaves: ['#3f8346', '#4f9a50', '#2f6c3e', '#68aa58', '#3a7a4a'], planter: ['#e4dccd', '#f2ebdf', '#6b5a48'], sun: '255,232,190', wall: 'cedar', view: 'forest', base: 'timber', brand: '#f0d7a4',
      sky: { day: ['#5f97d6', '#b5d6ee', '#fbe6cc'], dusk: ['#49598f', '#e2a58f', '#ffd3a3'], night: ['#0c1630', '#1b2c52', '#3b4a72'] },
    },
    waterline: {
      oak: ['#c7b08f', '#c0a988', '#cdb695', '#bba483', '#c4ad8c', '#b59e7d'], walnut: ['#5c4333', '#553d2e', '#654a39', '#4e382a', '#594031'], plank: 'rgba(60,44,30,.26)',
      stone: { base: ['#dfdcd5', '#d9d6ce'], speck: ['#c6c2b9', '#aeaaa1', '#ece9e2'], seam: 'rgba(96,94,88,.22)' },
      face: { back: '#d5d1c8', left: '#bdb9b0', top: '#efece5', line: 'rgba(50,50,48,.3)', slat: 'rgba(70,68,62,.16)' },
      mull: { c: '#23262b', w: 0.03, hi: 'rgba(255,255,255,.22)' }, header: '#a98e6c', sill: '#3a3d43',
      rail: { glass: 'rgba(200,226,236,.12)', foot: '#2b2e34', top: '#2b2e34', post: '#23262b', edge: 'rgba(20,22,26,.5)', hi: 'rgba(255,255,255,.28)' },
      desk: { base: '#b89f7d', top: '#cdb695', south: '#a58c6b', east: '#8f7859', hi: 'rgba(255,245,225,.5)', leg: '#1f2126' }, chair: { base: '#3e5560', top: '#4f6b78', south: '#344853', east: '#2b3c45' },
      leaves: ['#4c7f5a', '#5f9069', '#3c6a4c', '#789f78', '#47755a'], planter: ['#3a3d43', '#4a4e55', '#54483a'], sun: '255,214,178', wall: 'library', view: 'lake', base: 'plinth', brand: '#efe6d4',
      sky: { day: ['#4f86c6', '#a6c8e6', '#fbe2c8'], dusk: ['#566a93', '#d8a6a4', '#ffc9a0'], night: ['#0d1730', '#1c2b4b', '#39496a'] },
    },
    foundry: {
      oak: ['#ad6b4d', '#a05f47', '#b97451', '#995746', '#aa634d', '#925342'], walnut: ['#69403a', '#58333a', '#72453d', '#53313a', '#663d3a'], plank: 'rgba(52,19,34,.48)',
      stone: { base: ['#fff0dc', '#f6e0d4'], speck: ['#efcbbd', '#fffbec', '#e6c6b7'], seam: 'rgba(139,76,83,.42)' },
      face: { back: '#85432e', left: '#5e2c2e', top: '#ffbd70', line: 'rgba(46,12,28,.38)', slat: 'rgba(50,12,24,.42)' },
      mull: { c: '#191929', w: 0.055, hi: 'rgba(255,190,140,.35)' }, header: '#592f33', sill: '#482329',
      rail: { glass: 'rgba(160,192,238,.14)', foot: '#ab5333', top: '#ffbb51', post: '#c57d37', edge: '#632b31', hi: '#fff6b0' },
      desk: { base: '#9b5431', top: '#db8948', south: '#995133', east: '#6b3528', hi: '#ffce81', leg: '#462233' }, chair: { base: '#343146', top: '#575167', south: '#353449', east: '#201d33' },
      leaves: ['#76a32c', '#99c644', '#285442', '#c7d944', '#477925'], planter: ['#543e42', '#bd9264', '#432932'], sun: '255,180,104', wall: 'brick', view: 'dusk', base: 'brick', brand: '#ffe89c',
      fixed: ['#182975', '#5764b8', '#f69a87'],
    },
    lantern: {
      oak: ['#a9794f', '#a17249', '#b08056', '#986b43', '#a5764c', '#8f643f'], walnut: ['#3f2c2a', '#392725', '#473230', '#332321', '#3c2a28'], plank: 'rgba(30,16,12,.34)',
      stone: { base: ['#ddd3c2', '#d6ccba'], speck: ['#a98e6c', '#c26b4c', '#37445c', '#f4ecdd'], seam: 'rgba(90,70,50,.22)' },
      face: { back: '#1f2230', left: '#181a26', top: '#c79a56', line: 'rgba(0,0,0,.5)', slat: 'rgba(199,154,86,.26)' },
      mull: { c: '#14161e', w: 0.05, hi: 'rgba(255,214,160,.3)' }, header: '#1b1e2a', sill: '#14161e',
      rail: { glass: 'rgba(255,214,170,.09)', foot: '#14161e', top: '#c79a56', post: '#14161e', edge: 'rgba(0,0,0,.55)', hi: 'rgba(255,226,170,.6)' },
      desk: { base: '#a9794f', top: '#c0915f', south: '#96683f', east: '#7e5733', hi: 'rgba(255,226,180,.45)', leg: '#14161e' }, chair: { base: '#b0563a', top: '#c76a4a', south: '#984830', east: '#7e3b27' },
      leaves: ['#2f6a55', '#3f7f66', '#25574a', '#4f9478', '#2a6050'], planter: ['#b0563a', '#c76a4a', '#3a2d22'], sun: null, wall: 'panels', view: 'night', base: 'windows', brand: '#ffd9a0',
      fixed: ['#070d20', '#14244a', '#3a3568'],
    },
  };
  let LOOK_ID = 'classic', LOOK = null;
  // The shared theme still owns the village, actor sizes and hit targets.
  // 3D builds its atlas between 2.5D frames, before in3d() turns true.
  // Scope the palette to a synchronous draw or a single slice of that build.
  const ORIGINAL_FOUNDRY = {
    oak: ['#8e6a4a', '#866344', '#967050', '#7e5c3f', '#8a6647', '#75553a'], walnut: ['#4a3122', '#442c1e', '#523728', '#3d281b', '#472f20'], plank: 'rgba(30,18,10,.36)',
    stone: { base: ['#8f8b84', '#89857e'], speck: ['#7b7770', '#a09c95', '#6e6a64'], seam: 'rgba(40,38,34,.32)' },
    face: { back: '#7e2a1f', left: '#65211a', top: '#a13a2a', line: 'rgba(30,10,8,.5)', slat: 'rgba(30,8,6,.3)' },
    mull: { c: '#1d2025', w: 0.04, hi: 'rgba(255,190,140,.22)' }, header: '#7d3f2f', sill: '#5a2c22',
    rail: { glass: 'rgba(210,200,190,.1)', foot: '#7e2a1f', top: '#c79a56', post: '#7e2a1f', edge: 'rgba(30,10,8,.55)', hi: 'rgba(255,214,160,.5)' },
    desk: { base: '#5e3f2c', top: '#74503a', south: '#503423', east: '#422b1d', hi: 'rgba(255,214,170,.28)', leg: '#7e2a1f' }, chair: { base: '#8c4436', top: '#a4543f', south: '#763629', east: '#622d22' },
    leaves: ['#3f6e47', '#4f8054', '#2f5a3a', '#5e8f5e', '#37624a'], planter: ['#2b2d31', '#3a3c42', '#3a2d22'], sun: '255,176,120', wall: 'brick', view: 'dusk', base: 'brick', brand: '#ead8b8',
    fixed: ['#11223e', '#2c5277', '#e39a72'],
  };
  let localOffice25 = null, localOffice3d = null;
  const foundryActors = () => LOOK_ID === 'foundry' && Office.scene === 'office';
  const foundry = () => LOOK === LOOKS.foundry && Office.scene === 'office';
  const surfaceKey = () => LOOK === ORIGINAL_FOUNDRY ? 'foundry-original' : LOOK === LOOKS.foundry ? 'foundry' : LOOK_ID;
  function withOfficeFinish(style, draw, preview = false) {
    if (!style || (!preview && Office.scene !== 'office')) return draw();
    const shared = LOOK;
    LOOK = style === 'pixel' || style === 'warm' ? LOOKS.foundry : LOOK_ID === 'foundry' ? ORIGINAL_FOUNDRY : shared;
    try { return draw(); } finally { LOOK = shared; }
  }
  // Bake light into the same surfaces both renderers use. Ellipses on the
  // ground follow the projection, so the glow stays put when the camera turns.
  function lightPool(c, x, y, rx, ry, tint, strength) {
    c.save();
    c.translate(x, y); c.scale(rx, ry);
    const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, rgba(tint, strength));
    g.addColorStop(0.42, rgba(tint, strength * 0.46));
    g.addColorStop(1, rgba(tint, 0));
    c.fillStyle = g; c.fillRect(-1, -1, 2, 2); c.restore();
  }
  function foundryWallLights(c, F, length, height) {
    for (let u = 2.25; u < length; u += 4.5) {
      const [x, y] = F(u, height - (u > length - 9 ? 2.65 : 0.76));
      const lit = !Office.lightsOff;
      if (lit) {
        lightPool(c, x, y + 40, 90, 118, '#ff913c', 0.68);
        lightPool(c, x, y + 19, 49, 66, '#ffce64', 0.7);
      }
      c.save(); c.translate(x, y); c.transform(1, -0.5, 0, 1, 0, 0);
      c.fillStyle = '#402032'; c.fillRect(-7, -9, 14, 17);
      poly(c, [[-12, 6], [-5, -4], [5, -4], [12, 6]], '#743b26', '#36172b', 2);
      c.fillStyle = lit ? '#fffac2' : '#c18556'; c.fillRect(-10, 6, 20, 5);
      c.restore();
      if (lit) lightPool(c, x, y + 8, 27, 24, '#ffed86', 0.85);
    }
  }
  const SPECKS = new Map();
  const lookDetail = (c) => Math.abs(c.getTransform().a) > 0.55;       // fine grain is invisible when zoomed far out
  function lookSky(day) {
    const L = LOOK;
    if (L.fixed) return L.fixed;
    const pick = (a, b, t) => a.map((v, i) => mix(v, b[i], t));
    return pick(pick(L.sky.day, L.sky.dusk, clamp(day.dusk || 0, 0, 1)), L.sky.night, clamp(day.dark, 0, 1));
  }
  function ridgeHeight(x, seed, base, amp) { return base + amp * (0.55 * Math.sin(x * 0.9 + seed) + 0.28 * Math.sin(x * 2.3 + seed * 2.1) + 0.12 * Math.sin(x * 5.7 + seed * 3.3) + 0.05 * Math.sin(x * 13 + seed)); }
  function fillRidge(c, x0, x1, step, yAt, h, fill) { c.beginPath(); c.moveTo(x0, yAt(-3)); for (let x = x0; x <= x1 + step; x += step) c.lineTo(x, yAt(h(x))); c.lineTo(x1 + step, yAt(-3)); c.closePath(); c.fillStyle = fill; c.fill(); }
  // the view: drawn with x in `unit`s along the ground and yAt(h) giving the height, so the backdrop and the windows share it
  function paintScape(c, sky, x0, x1, unit, yAt, seedName, dark) {
    const L = LOOK, r = seeded(`${LOOK_ID}-${seedName}`), s0 = r() * 9, X = (x) => x / unit, far = sky[2], ink = mix(sky[1], '#1b2433', 0.55);
    if (L.view === 'forest' || L.view === 'lake') {
      const lake = L.view === 'lake', layers = lake ? [[1.3, 0.55, 0.24], [0.86, 0.42, 0.46], [0.46, 0.26, 0.7]] : [[0.72, 0.2, 0.3], [0.46, 0.16, 0.55], [0.22, 0.12, 0.8]];
      layers.forEach(([b, a, m], i) => {
        const col = mix(far, lake ? mix('#49607a', ink, dark) : mix('#3f6a55', ink, dark), m), s = s0 + i * 2.7, h = (x) => ridgeHeight(X(x), s, b, a) + (lake ? 0 : 0.035 * Math.abs(Math.sin(X(x) * 21 + i)));
        fillRidge(c, x0, x1, unit * 0.06, yAt, h, col);
        if (lake) { c.globalAlpha = 0.34; fillRidge(c, x0, x1, unit * 0.08, (v) => yAt(-v * 0.8), (x) => Math.max(0, h(x)), col); c.globalAlpha = 1; }
      });
      if (lake) {
        const w0 = yAt(0), w1 = yAt(-3), g = c.createLinearGradient(0, w0, 0, w1); g.addColorStop(0, rgba(mix(far, sky[1], 0.5), 0.36)); g.addColorStop(0.5, rgba(mix(sky[1], '#2f7184', 0.62), 0.82)); g.addColorStop(1, rgba(mix(sky[0], '#1f5266', 0.62), 0.96));
        c.fillStyle = g; c.fillRect(x0, Math.min(w0, w1), x1 - x0, Math.abs(w1 - w0));
        c.fillStyle = rgba(mix(far, '#ffffff', 0.5), 0.26);
        for (let i = 0; i < 90; i++) { const h = -0.03 - r() * r() * 2.4, x = x0 + r() * (x1 - x0), l = unit * (0.08 + r() * 0.34) * (1 - h * 0.5); c.fillRect(x, yAt(h), l, Math.max(0.35, unit * 0.007)); }
      }
      return;
    }
    // a city: two rows of blocks with lit windows
    [[0.45, 0.95, 0.42, 0.34], [0.8, 1.7, 0.75, 0.3]].forEach(([minH, maxH, m, lit], row) => {
      const col = mix(far, L.view === 'dusk' ? '#17202e' : '#0a1024', 0.55 + m * 0.5);
      let x = x0 - r() * unit;
      while (x < x1) {
        const w = unit * (0.26 + r() * 0.4), h = minH + r() * r() * (maxH - minH), top = yAt(h), bot = yAt(-1), px = Math.abs(yAt(1) - yAt(0));
        c.fillStyle = col; c.fillRect(x, Math.min(top, bot), w, Math.abs(bot - top));
        const cell = unit * 0.034;
        for (let wx = x + cell * 0.7; wx < x + w - cell * 0.6; wx += cell) for (let hh = 0.05; hh < h - 0.03; hh += cell * 1.45 / (px / 1)) {
          if (r() > lit) continue;
          c.fillStyle = ['#ffcf8e', '#ffb56a', '#a9c7ff', '#ffe6bd'][Math.floor(r() * 4)]; c.globalAlpha = 0.38 + r() * (row ? 0.5 : 0.3);
          c.fillRect(wx, yAt(hh + cell * 0.8 / px), cell * 0.55, cell * 0.8);
        }
        c.globalAlpha = 1; x += w + unit * r() * 0.03;
      }
    });
  }
  function drawLookBackdrop(c, W, H, day, wx) {
    const sky = lookSky(day), horizon = H * (LOOK.view === 'lake' ? 0.6 : 0.68), S = Math.max(W, H), gloom = wx === 'storm' ? 0.5 : wx === 'mist' ? 0.22 : 0;
    const veil = (hex) => mix(hex, wx === 'storm' ? '#454b60' : '#d9dde2', gloom * (LOOK.fixed ? 0.3 : 1) * (1 - day.dark * 0.6));
    const g = c.createLinearGradient(0, 0, 0, horizon); g.addColorStop(0, veil(sky[0])); g.addColorStop(0.68, veil(sky[1])); g.addColorStop(1, veil(sky[2]));
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    const r = seeded(`${LOOK_ID}-sky`), night = foundry() || LOOK.view === 'night' || day.dark > 0.55;
    if (night) { c.fillStyle = 'rgba(255,255,255,.8)'; for (let i = 0; i < 150; i++) { const a = r(); c.globalAlpha = a * 0.7; c.fillRect(r() * W, r() * r() * horizon, 1 + a * 0.6, 1 + a * 0.6); } c.globalAlpha = 1; }
    if (wx !== 'storm') {
      const sx = W * 0.72, sy = horizon * (night ? 0.26 : LOOK.view === 'dusk' ? 0.94 : 0.42), R = S * (night ? 0.2 : 0.42), col = night ? '220,228,255' : LOOK.view === 'dusk' ? '255,160,108' : '255,238,205', sg = c.createRadialGradient(sx, sy, 0, sx, sy, R);
      sg.addColorStop(0, `rgba(${col},${night ? 0.34 : 0.72})`); sg.addColorStop(0.2, `rgba(${col},.2)`); sg.addColorStop(1, `rgba(${col},0)`); c.fillStyle = sg; c.fillRect(0, 0, W, H);
      if (foundry()) {
        const radius = S * 0.015;
        lightPool(c, sx, sy, radius * 4, radius * 4, '#ffac66', 0.55);
        c.fillStyle = '#fff7c4'; c.beginPath(); c.arc(sx, sy, radius, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#ffdaa1';
        for (const [u, v, size] of [[-0.37, 0.23, 0.26], [0.2, -0.47, 0.17], [0.47, 0.21, 0.13]]) {
          c.beginPath(); c.arc(sx + radius * u, sy + radius * v, size * radius, 0, Math.PI * 2); c.fill();
        }
      } else if (night) { c.fillStyle = '#dfe3ee'; c.beginPath(); c.arc(sx, sy, S * 0.0115, 0, Math.PI * 2); c.fill(); c.fillStyle = 'rgba(170,178,200,.35)'; c.beginPath(); c.arc(sx - S * 0.003, sy + S * 0.002, S * 0.0035, 0, Math.PI * 2); c.arc(sx + S * 0.004, sy - S * 0.003, S * 0.002, 0, Math.PI * 2); c.fill(); }
    }
    const puff = mix(sky[2], '#ffffff', night ? 0.08 : 0.62);
    for (let i = 0; i < 30; i++) {
      const x = r() * W, y = horizon * (0.08 + r() * 0.62), w = S * (0.05 + r() * 0.13), a = (night ? 0.06 : 0.2) * (0.4 + r() * 0.6) * (1 + gloom);
      for (let k = 0; k < 4; k++) { const px = x + (k - 1.5) * w * 0.55, py = y + (r() - 0.5) * w * 0.1, rg = c.createRadialGradient(px, py, 0, px, py, w * 0.62); rg.addColorStop(0, rgba(puff, a)); rg.addColorStop(1, rgba(puff, 0)); c.fillStyle = rg; c.save(); c.translate(px, py); c.scale(1, 0.26); c.translate(-px, -py); c.fillRect(px - w, py - w, w * 2, w * 2); c.restore(); }
    }
    const unit = Math.min(W, H * 1.6) * 0.16;
    if (!foundry() || !Office.world?.garden) paintScape(c, sky, -20, W + 20, unit, (h) => horizon - h * unit, 'back', day.dark);
    const fg = c.createLinearGradient(0, horizon, 0, H); fg.addColorStop(0, rgba(sky[2], 0)); fg.addColorStop(1, rgba(mix(sky[0], '#0a0e18', 0.5), LOOK.view === 'lake' ? 0.3 : 0.86));
    c.fillStyle = fg; c.fillRect(0, horizon, W, H - horizon);
    return true;
  }
  // bricks are one small tile drawn once and laid as a pattern, so a brick wall costs a single fill when the cache is rebuilt
  let BRICK_TILE = null;
  function brickTile() {
    if (BRICK_TILE) return BRICK_TILE;
    const k = 200, cv = document.createElement('canvas'); cv.width = 2.4 * k; cv.height = 1.6 * k;
    const g = cv.getContext('2d'), r = seeded('brick-tile'), tones = ['#8c4331', '#9b4e38', '#7c3a2c', '#a65a41', '#713528', '#964c37'], h = 0.1 * k, w = 0.3 * k;
    g.fillStyle = '#574a41'; g.fillRect(0, 0, cv.width, cv.height);
    for (let row = 0; row < 16; row++) for (let i = -1; i < 9; i++) { g.fillStyle = tones[Math.floor(r() * tones.length)]; g.fillRect(i * w + (row % 2 ? w / 2 : 0) + 1.2, row * h + 1.2, w - 2.4, h - 2.4); }
    return (BRICK_TILE = cv);
  }
  function paintBricks(c, wall, u0, u1, z0, z1) {
    c.save();
    if (wall === 'north') c.transform(HX, HY, 0, -ZU, 0, 0); else if (wall === 'west') c.transform(-HX, HY, 0, -ZU, 0, 0);
    const p = c.createPattern(brickTile(), 'repeat'); p.setTransform(new DOMMatrix().scale(1 / 200)); c.fillStyle = p; c.fillRect(u0, z0, u1 - u0, z1 - z0);
    c.restore();
  }
  function lookBrand(c, w, F, u0, room, zb, fill, under, sub) {
    const name = String(w.brand || 'Deskside Office'), [x0, y0] = F(u0, zb);
    c.save(); c.translate(x0, y0); c.transform(1, -HY / HX, 0, 1, 0, 0);
    let size = 50; c.font = `500 ${size}px Mitr, "IBM Plex Sans Thai", sans-serif`;
    if (c.measureText(name).width > room * HX) { size = Math.max(22, Math.floor((size * room * HX) / c.measureText(name).width)); c.font = `500 ${size}px Mitr, "IBM Plex Sans Thai", sans-serif`; }
    if (under) { c.fillStyle = under; c.fillText(name, 2, 2.4); }
    c.fillStyle = fill; c.fillText(name, 0, 0);
    if (sub) { c.font = `500 ${Math.round(size * 0.22)}px Mitr, sans-serif`; if ('letterSpacing' in c) c.letterSpacing = `${Math.round(size * 0.12)}px`; c.globalAlpha = 0.72; c.fillText(sub, 0, size * 0.42); c.globalAlpha = 1; }
    c.restore();
  }
  function paintFoundryLights(c, w, lit) {
    // Sample each fixture's actual floor rather than assuming that all
    // departments or user decorations are on the same terrace.
    for (const o of w.objects) {
      if (o.flat || !o.w || !o.d) continue;
      const [x, y] = P(o.x + o.w / 2, o.y + o.d / 2, elAt(o.x, o.y));
      if (o.type === 'hologlobe') lightPool(c, x, y, 156, 78, '#58ecff', 0.6);
      if (lit && ['desk', 'bossdesk', 'cafetable', 'pendant', 'atree', 'lamp', 'altar'].includes(o.type))
        lightPool(c, x, y, 146, 73, '#ffbb60', 0.45);
      if (['desk', 'bossdesk', 'chair', 'rack', 'atree', 'shelf', 'arcade', 'pooltable'].includes(o.type)) {
        const size = 24 * (o.w + o.d);
        lightPool(c, x + 7, y + 5, size, size * 0.52, '#240f2c', 0.55);
      }
    }
    if (lit) {
      for (let y = 2.25; y < w.H; y += 4.5)
        lightPool(c, ...P(1.2, y, elAt(1, y)), 123, 64, '#ffb048', 0.38);
    }
  }
  function drawLookWest(c, w, WH) {
    const L = LOOK, F = (u, z) => P(0, u, z), len = w.H, rnd = seeded(`${LOOK_ID}-west`), wall = [F(0, 0), F(len, 0), F(len, WH), F(0, WH)], [, gt] = F(len, WH), [, gb] = F(len, 0);
    const band = (u0, u1, z0, z1, col) => poly(c, [F(u0, z0), F(u1, z0), F(u1, z1), F(u0, z1)], col, null);
    const shadeWall = (top, bottom) => { const g = c.createLinearGradient(0, gt, 0, gb); g.addColorStop(0, top); g.addColorStop(1, bottom); return g; };
    if (L.wall === 'cedar') {
      poly(c, wall, shadeWall('#8f6c47', '#6d4f33'), null);
      for (let u = 0, i = 0; u < len; u += 0.2, i++) band(u + 0.025, u + 0.165, 0.08, WH - 0.1, shadeWall(mix('#c49f74', '#a9845b', (i * 7 % 5) / 5), mix('#a07c54', '#8a6844', (i * 3 % 4) / 4)));
      band(0, len, WH - 0.34, WH - 0.02, '#5a4230'); const ivy = seeded('look-cedar');
      for (let u = 0.2; u < len; u += 0.5 + ivy() * 0.9) vine(c, strandPts(F, u, WH - 0.26, 0.5 + ivy() * 1.9, ivy), ivy, { flowers: 0 });
      lookBrand(c, w, F, len - 2.4, len - 7, WH - 1.3, L.brand, 'rgba(42,26,14,.65)', 'AI DEV STUDIO');
    } else if (L.wall === 'library') {
      poly(c, wall, shadeWall('#4f3a2c', '#34261d'), null);
      const shelfH = 0.42, colW = 1.5, pal = ['#c9a877', '#8a4a3a', '#3f5a68', '#ece0c8', '#6d7a55', '#2d3138', '#b9713f'], paths = pal.map(() => new Path2D());
      for (let z = 0.16; z + shelfH < WH - 0.3; z += shelfH) {
        band(0, len, z - 0.03, z, '#6a4e3b');
        for (let u = 0.05; u < len - 0.05;) { const t = 0.03 + rnd() * 0.05, h = shelfH * (0.5 + rnd() * 0.36); if (((u / colW) % 1) > 0.04 && rnd() > 0.1) { const p = paths[Math.floor(rnd() * pal.length)], q = [F(u, z), F(u + t, z), F(u + t, z + h), F(u, z + h)]; p.moveTo(q[0][0], q[0][1]); p.lineTo(q[1][0], q[1][1]); p.lineTo(q[2][0], q[2][1]); p.lineTo(q[3][0], q[3][1]); p.closePath(); } u += t + 0.006; }
      }
      pal.forEach((t, i) => { c.fillStyle = t; c.fill(paths[i]); });
      for (let u = 0; u < len; u += colW) band(u - 0.02, u + 0.03, 0.1, WH - 0.2, '#6a4e3b');
      band(len - 7, len - 2, WH - 1.72, WH - 0.86, '#2c2019'); lookBrand(c, w, F, len - 2.4, 4.4, WH - 1.36, L.brand, null, 'AI DEV STUDIO');
    } else if (L.wall === 'brick') {
      paintBricks(c, 'west', 0, len, 0, WH);
      poly(c, wall, shadeWall('rgba(255,170,110,.05)', 'rgba(16,6,4,.3)'), null);
      for (let u = 4.5; u < len; u += 4.5) { band(u - 0.13, u + 0.13, 0, WH, '#7e2a1f'); band(u + 0.07, u + 0.13, 0, WH, 'rgba(0,0,0,.25)'); }
      if (L === ORIGINAL_FOUNDRY) {
        lookBrand(c, w, F, len - 2.4, len - 7, WH - 1.3, 'rgba(238,222,192,.74)', null, 'AI DEV WORKS');
      } else {
        foundryWallLights(c, F, len, WH);
        c.save();
        if (!Office.lightsOff) { c.shadowColor = '#ff8725'; c.shadowBlur = 13; }
        lookBrand(c, w, F, len - 1.4, 7.8, WH - 1.7, L.brand, '#45132b', null);
        c.restore();
      }
    } else {
      poly(c, wall, '#14161f', null); const cols = ['#a8452f', '#d29a4e', '#2f5d57', '#6b3a4e', '#3e6275', '#c9a273'], pw = 2.25, ph = (WH - 0.4) / 2;
      for (let row = 0; row < 2; row++) for (let i = 0, u = 0.06; u < len - 0.1; i++, u += pw) {
        const z = 0.12 + row * ph, col = cols[(i * 2 + row * 3) % cols.length], [ax, ay] = F(u + pw / 2, z + ph * 0.92), [bx, by] = F(u + pw / 2, z), g = c.createLinearGradient(ax, ay, bx, by);
        g.addColorStop(0, mix(col, '#ffe2ae', 0.42)); g.addColorStop(0.42, col); g.addColorStop(1, shade(col, -0.38));
        poly(c, [F(u, z), F(u + pw - 0.08, z), F(u + pw - 0.08, z + ph - 0.08), F(u, z + ph - 0.08)], g, null);
        band(u + pw / 2 - 0.3, u + pw / 2 + 0.3, z + ph - 0.2, z + ph - 0.16, '#fff0cf');
      }
      band(len - 8, len - 2, WH - 1.68, WH - 0.86, '#14161f'); lookBrand(c, w, F, len - 2.5, 5.2, WH - 1.36, L.brand, null, 'AI DEV HOUSE');
    }
    band(0, len, 0, 0.1, L.sill); band(len - 0.12, len, 0, WH, L.header);
  }
  function drawLookWalls(c, w, day) {
    const L = LOOK, WH = w.atrium ? w.top - 0.4 : WALL_H, LO = 0.12, HI = WH - 0.24, sky = lookSky(day), M = L.mull;
    const win = (wall, len) => {
      const F = wall === 'north' ? (u, z) => P(u, 0, z) : (u, z) => P(0, u, z), pane = [F(0, LO), F(len, LO), F(len, HI), F(0, HI)], band = (u0, u1, z0, z1, col, st = null) => poly(c, [F(u0, z0), F(u1, z0), F(u1, z1), F(u0, z1)], col, st);
      c.save(); c.beginPath(); pane.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); c.clip();
      c.save(); c.transform(wall === 'north' ? HX : -HX, HY, 0, -ZU, 0, 0);
      const g = c.createLinearGradient(0, HI, 0, LO); g.addColorStop(0, sky[0]); g.addColorStop(0.62, sky[1]); g.addColorStop(1, sky[2]); c.fillStyle = g; c.fillRect(-1, LO - 1, len + 2, HI - LO + 2);
      paintScape(c, sky, -1, len + 1, 3.6, (h) => LO + (L.view === 'lake' ? 1.15 : 0.32) + h * 0.8, `view-${wall}`, day.dark);
      c.restore();
      poly(c, pane, `rgba(150,190,215,${0.07 + day.dark * 0.04})`, null); c.restore();
      if (L.wall === 'brick' && wall === 'north') for (let u = 0; u <= len + 0.1; u += 4.5) { const a = Math.max(0, u - 0.34), b = Math.min(len, u + 0.34); paintBricks(c, wall, a, b, 0, WH); band(u - 0.08, u + 0.08, 0, WH, '#7e2a1f'); }
      for (let i = 0; i <= len; i++) { band(i - M.w, i + M.w, LO, HI, M.c); band(i + M.w * 0.3, i + M.w * 0.8, LO, HI, M.hi); }
      for (const tz of w.atrium ? [ATRIUM.EL[1] + 0.06, ATRIUM.EL[0] + 0.06, ATRIUM.EL[0] + 2.18] : [2.18]) band(0, len, tz, tz + M.w * 0.8, M.c);
      band(0, len, 0, LO, L.sill, 'rgba(20,14,10,.3)'); band(0, len, HI, WH, L.header, 'rgba(20,14,10,.3)');
      if (L.wall === 'cedar') for (let u = 0.12; u < len; u += 0.26) band(u, u + 0.14, HI + 0.04, WH - 0.03, mix('#c49f74', '#a9845b', (Math.floor(u * 9) % 5) / 5));
    };
    quad(c, [0, 0, 0], [w.W, 0, 0], [w.W, 0, WH], [0, 0, WH], L.header, null); quad(c, [0, 0, 0], [0, w.H, 0], [0, w.H, WH], [0, 0, WH], L.sill, null);
    win('north', w.W);
    if (w.atrium) drawLookWest(c, w, WH); else win('west', w.H);
    // the roof's edge: rafters running in from the walls, the thing that made the timber halls read as architecture
    const top = L.face.top, cap = L.wall === 'brick' ? '#7e2a1f' : L.wall === 'panels' ? '#14161e' : L.wall === 'library' ? '#3a2b21' : '#a9845b';
    quad(c, [0, -0.2, WH], [w.W, -0.2, WH], [w.W, 0, WH], [0, 0, WH], top, 'rgba(30,20,12,.3)'); quad(c, [-0.2, -0.2, WH], [0, -0.2, WH], [0, w.H, WH], [-0.2, w.H, WH], top, 'rgba(30,20,12,.3)');
    const col = { base: cap, top: shade(cap, 0.14), south: shade(cap, -0.08), east: shade(cap, -0.24), hi: 'rgba(255,240,220,.22)' };
    for (let x = 1; x < w.W; x += 1.5) box(c, x - 0.05, 0, WH - 0.02, 0.1, 0.8, 0.1, col, null);
    for (let y = 1; y < w.H; y += 1.5) box(c, 0, y - 0.05, WH - 0.02, 0.8, 0.1, 0.1, col, null);
  }
  function drawLookBase(c, w) {
    const L = LOOK, top = -SLAB, bot = -SLAB - TOWER_DEEP, kind = L.base;
    [{ m: [HX, HY, 0, -ZU, -w.H * HX, w.H * HY], len: w.W, tone: 0, id: 's' }, { m: [-HX, HY, 0, -ZU, w.W * HX, w.W * HY], len: w.H, tone: 0.2, id: 'e' }].forEach((f) => {
      c.save(); c.transform(...f.m); c.beginPath(); c.rect(0, bot, f.len, top - bot); c.clip();
      const r = seeded(`${LOOK_ID}-base-${f.id}`), rect = (x, z, wd, h, col) => { c.fillStyle = col; c.fillRect(x, z, wd, h); };
      if (kind === 'timber') {
        rect(0, bot, f.len, top - bot, '#70533a');
        for (let u = 0, i = 0; u < f.len; u += 0.18, i++) rect(u, bot, 0.13, top - bot, mix('#a9845b', '#8f6e4a', (i * 7 % 5) / 5));
        for (let z = top - 0.9; z > bot; z -= 1.15) { rect(0, z - 0.09, f.len, 0.09, '#4d3827'); rect(0, z, f.len, 0.03, 'rgba(255,226,180,.3)'); }
      } else if (kind === 'plinth') {
        rect(0, bot, f.len, top - bot, '#b9b6ad');
        for (let z = top; z > bot; z -= 0.42) rect(0, z - 0.012, f.len, 0.012, 'rgba(70,68,62,.2)');
        for (let u = 0; u < f.len; u += 1.25) rect(u, bot, 0.012, top - bot, 'rgba(70,68,62,.18)');
      } else if (kind === 'brick') {
        paintBricks(c, null, 0, f.len, bot, top);
        for (let u = 1.1; u + 1.5 < f.len; u += 3.2) { rect(u - 0.08, top - 2.9, 1.66, 2.3, '#3f1d17'); rect(u, top - 2.8, 1.5, 2.12, '#ffbf85'); rect(u, top - 2.8, 1.5, 0.9, '#d98757'); for (let k = 1; k < 4; k++) rect(u + k * 0.375 - 0.015, top - 2.8, 0.03, 2.12, '#2c1a15'); rect(u, top - 1.8, 1.5, 0.03, '#2c1a15'); }
      } else {
        rect(0, bot, f.len, top - bot, '#12141d'); const cols = ['#ffcf8e', '#f2a65f', '#d9694b', '#6fb2a0', '#ffe6bd', '#8a78c8'];
        for (let z = top - 0.28; z > bot; z -= 1.05) { rect(0, z - 0.8, f.len, 0.05, '#c79a56'); for (let u = 0.12; u < f.len - 0.5; u += 0.74) { if (r() < 0.2) continue; const col = cols[Math.floor(r() * cols.length)]; rect(u, z - 0.68, 0.62, 0.6, col); rect(u, z - 0.68, 0.62, 0.22, 'rgba(10,8,16,.32)'); } }
      }
      if (f.tone) rect(0, bot, f.len, top - bot, `rgba(10,8,14,${f.tone})`);
      const g = c.createLinearGradient(0, top, 0, top - 0.5); g.addColorStop(0, 'rgba(10,8,12,.34)'); g.addColorStop(1, 'rgba(10,8,12,0)'); c.fillStyle = g; c.fillRect(0, top - 0.5, f.len, 0.5);
      c.globalCompositeOperation = 'destination-out'; const fade = c.createLinearGradient(0, bot + 2.7, 0, bot + 0.2); fade.addColorStop(0, 'rgba(0,0,0,0)'); fade.addColorStop(1, 'rgba(0,0,0,1)'); c.fillStyle = fade; c.fillRect(0, bot, f.len, 2.8);
      c.restore();
    });
  }
  function lookStone(c, x, y, detail) {
    const S = LOOK.stone, h = hash(x * 131 + y * 17);
    const add = (k, f) => { if (!SPECKS.has(k)) SPECKS.set(k, new Path2D()); f(SPECKS.get(k)); }, e = 0.012;
    add(`base${((x >> 1) + (y >> 1)) % 2}`, (p) => { const q = [P(x - e, y - e), P(x + 1 + e, y - e), P(x + 1 + e, y + 1 + e), P(x - e, y + 1 + e)]; p.moveTo(q[0][0], q[0][1]); p.lineTo(q[1][0], q[1][1]); p.lineTo(q[2][0], q[2][1]); p.lineTo(q[3][0], q[3][1]); p.closePath(); });
    if (!detail) return;
    const r = seeded(h);
    for (let i = 0; i < 9; i++) { const [px, py] = P(x + r(), y + r()), s = 0.7 + r() * 1.4; add(S.speck[Math.floor(r() * S.speck.length)], (p) => { p.moveTo(px - s, py); p.lineTo(px, py - s * 0.5); p.lineTo(px + s, py); p.lineTo(px, py + s * 0.5); p.closePath(); }); }
    add('seam', (p) => { if (x % 2 === 0) { const a = P(x, y), b = P(x, y + 1); p.moveTo(a[0], a[1]); p.lineTo(b[0], b[1]); } if (y % 2 === 0) { const a = P(x, y), b = P(x + 1, y); p.moveTo(a[0], a[1]); p.lineTo(b[0], b[1]); } });
  }
  function flushLookStone(c) {
    for (const k of ['base0', 'base1']) if (SPECKS.has(k)) { c.fillStyle = LOOK.stone.base[+k[4]]; c.fill(SPECKS.get(k)); SPECKS.delete(k); }
    for (const [k, p] of SPECKS) { if (k === 'seam') { c.strokeStyle = LOOK.stone.seam; c.lineWidth = 0.8; c.stroke(p); } else { c.fillStyle = k; c.fill(p); } }
    SPECKS.clear();
  }
  // bars of sun from every pane of the north glass, lying across whichever floor meets that wall
  function drawLookSun(c, w, day) {
    const L = LOOK; if (!L.sun || day.dark > 0.8) return;
    const a = 0.16 * (1 - day.dark), el = (x, y) => (w.tiles[y] && w.tiles[y][x] ? w.tiles[y][x].el || 0 : -9);
    for (let x = 0; x < w.W; x++) {
      const e = el(x, 0); let n = 0; while (n < 5 && el(x, n) === e) n++;
      if (n < 2) continue;
      const sx = n * 0.42, g = (() => { const p = P(x + 0.5, 0, e), q = P(x + 0.5 + sx, n, e), cg = c.createLinearGradient(p[0], p[1], q[0], q[1]); cg.addColorStop(0, `rgba(${L.sun},${a})`); cg.addColorStop(1, `rgba(${L.sun},0)`); return cg; })();
      poly(c, [P(x + 0.1, 0.02, e), P(x + 0.9, 0.02, e), P(x + 0.9 + sx, n, e), P(x + 0.1 + sx, n, e)], g, null);
    }
  }
  const TREE_SPRITES = new Map();
  function drawLookTree(c, o, dark) {
    const k = Math.abs(c.getTransform().a);
    if (!(k > 0) || REC_3D) return paintLookTree(c, o, dark);   // the 3D view records the planter: paint it, not the sprite
    const [bx, by] = P(o.x + 1, o.y + 1, 0), [, ty] = P(o.x + 1, o.y + 1, 3.25), x0 = bx - 92, y0 = ty - 118, w = 184, h = by - y0 + 44;
    const key = `${surfaceKey()}|${o.x},${o.y}|${Math.round(clamp(dark, 0, 1) * 8)}|${Math.round(k * 20)}`;
    let sp = TREE_SPRITES.get(key);
    if (!sp) {
      if (TREE_SPRITES.size > 48) TREE_SPRITES.clear();
      const cv = document.createElement('canvas'); cv.width = Math.ceil(w * k) + 2; cv.height = Math.ceil(h * k) + 2;
      const g = cv.getContext('2d'); g.setTransform(k, 0, 0, k, -x0 * k, -y0 * k); g.lineJoin = 'round'; g.lineCap = 'round';
      paintLookTree(g, o, dark);
      TREE_SPRITES.set(key, (sp = cv));
    }
    c.drawImage(sp, x0, y0, sp.width / k, sp.height / k);
  }
  function paintLookTree(c, o, dark) {
    const L = LOOK, cx = o.x + 1, cy = o.y + 1, rnd = seeded(hash(`ltree${o.x},${o.y}`));
    const ring = (r, z) => Array.from({ length: 33 }, (_, i) => { const t = (i / 32) * Math.PI * 2; return P(cx + r * Math.cos(t), cy + r * Math.sin(t), z); });
    const half = (r, z) => Array.from({ length: 17 }, (_, i) => { const t = -Math.PI / 4 + (i / 16) * Math.PI; return P(cx + r * Math.cos(t), cy + r * Math.sin(t), z); });
    floorEllipse(c, cx + 0.25, cy + 0.2, 1.5, 'rgba(24,20,16,.14)', 0.003, 1); floorEllipse(c, cx + 0.08, cy + 0.08, 0.98, 'rgba(24,20,16,.2)', 0.004, 1);
    poly(c, [...half(0.86, 0), ...half(0.86, 0.5).reverse()], L.planter[0], 'rgba(30,24,20,.3)', 0.8); poly(c, ring(0.86, 0.5), L.planter[1], 'rgba(30,24,20,.3)', 0.8); poly(c, ring(0.72, 0.51), L.planter[2], null);
    rec3(cx, cy, 0, 0.86, 0.5);
    const [bx, by] = P(cx, cy, 0.5), [tx, ty] = P(cx, cy, 3.25), bark = mix('#6e5038', L.leaves[2], 0.08);
    c.lineCap = 'round'; c.strokeStyle = bark; c.lineWidth = 8; c.beginPath(); c.moveTo(bx, by); c.quadraticCurveTo(bx + 5, (by + ty) / 2, tx - 2, ty + 14); c.stroke();
    c.strokeStyle = 'rgba(255,226,190,.2)'; c.lineWidth = 2; c.beginPath(); c.moveTo(bx - 2, by); c.quadraticCurveTo(bx + 3, (by + ty) / 2, tx - 4, ty + 14); c.stroke();
    c.strokeStyle = bark; c.lineWidth = 4; c.beginPath(); for (const [dx, dy] of [[-34, -8], [32, -12], [-14, -30], [16, -32]]) { c.moveTo(tx - 2, ty + 14); c.quadraticCurveTo(tx + dx * 0.35, ty + dy * 0.1, tx + dx, ty + dy); } c.stroke();
    const night = clamp(dark, 0, 1), tint = (hex, k) => mix(shade(hex, k), '#16263a', night * (foundry() ? 0.14 : 0.62)), R = 68, leaves = [];
    for (const [ox, oy, rx, ry, col] of [[-22, -14, 42, 28, 2], [24, -16, 42, 28, 2], [0, -32, 44, 26, 2]]) { c.fillStyle = tint(L.leaves[col], -0.22); c.beginPath(); c.ellipse(tx + ox, ty + oy, rx, ry, 0, 0, Math.PI * 2); c.fill(); }
    for (let k = 0; k < 190; k++) { const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()), lx = Math.cos(a) * d * R, ly = Math.sin(a) * d * 41 - 20; leaves.push([lx, ly, rnd(), rnd(), rnd()]); }
    leaves.sort((p, q) => p[1] - q[1]);
    for (const [lx, ly, u, v, s] of leaves) { const lit = clamp(0.5 - ly / 90 - lx / 170, 0, 1), base = L.leaves[Math.floor(u * L.leaves.length)]; c.fillStyle = tint(base, -0.14 + lit * 0.24); c.beginPath(); c.ellipse(tx + lx, ty + ly, 5 + s * 3.4, 2.7 + s * 1.5, v * Math.PI, 0, Math.PI * 2); c.fill(); }
  }
  /* ================= the Japanese garden round the building (config.office.surround = 'zen') =================
     From the Design "รอบออฟฟิศ" concept 3: instead of the tower
     going down into the clouds, the office stands on a garden plinth: raked gravel round the walls, rocks in rings of
     ripples, stepping stones, a koi pond with a red bridge, stone lanterns, cherry, maple and pine, a bamboo fence.
     The ground and all that lies flat on it is painted with the floor (2.5D cache; a ground texture of its own in 3D).
     What stands up in front of the building is a static item like the furniture, ordered with it, a card in 3D.
     Nothing upright goes behind the back walls: 3D paints cards in order without a depth test, so they would show
     through the walls. The bamboo grove along the back edges is painted into the 2.5D floor only, under the walls. */
  let SURROUND = '';
  const GB = 8, GF = 14, GZ = -SLAB, G_WALL = 1.6;   // the garden's reach behind / in front, its ground height, its plinth face
  const G_STONE = { base: '#a8a499', top: '#bcb8ad', south: '#8f8b80', east: '#78746a', hi: 'rgba(255,255,255,.18)' };
  const gardenFor = (w) => (SURROUND === 'zen' && w && !w.ring && w.kind !== 'village' ? makeGarden(w) : null);
  function makeGarden(w) {
    const W = w.W, H = w.H, r = seeded(`garden-${W}x${H}`);
    const g = { x0: -GB, y0: -GB, x1: W + GF, y1: H + GF, gx0: -2.6, gy0: -2.6, gx1: W + 6.5, gy1: H + 6.5 };
    g.pond = { x: Math.max(4, Math.round(W * 0.2)), y: H + 10, r: 3.4 };
    g.path = Math.round(W * 0.5);
    g.rocks = [[W + 3.4, H * 0.52, 1.05], [W * 0.68, H + 3.6, 1.2], [W * 0.3, H + 3.9, 0.75]].map(([x, y, k]) => ({ x, y, r: k }));
    g.lanterns = [[W + 1.7, H + 1.7], [g.path + 2.4, H + 5.2], [W + 5.2, H * 0.2], [g.pond.x + 4.9, g.pond.y - 2.6], [W * 0.84, H + 5.4], [W + 4.6, H * 0.8]];
    const kind = () => { const v = r(); return v < 0.58 ? 'sakura' : v < 0.8 ? 'maple' : 'pine'; };
    const clear = (x, y) => Math.hypot(x - g.pond.x, y - g.pond.y) > g.pond.r + 2.8 && Math.abs(x - g.path) > 2.8;
    g.trees = [];
    for (let x = -5; x < W + 12; x += 5.4 + r() * 2.4) { const y = H + 9 + r() * 3.2; if (clear(x, y)) g.trees.push({ x, y, kind: kind() }); }
    for (let y = -5; y < H + 7; y += 5.4 + r() * 2.4) g.trees.push({ x: W + 9 + r() * 3.2, y, kind: kind() });
    g.stones = [];
    for (let y = H + 0.9, i = 0; y < g.y1 - 1.4; y += 1.05, i++) g.stones.push([g.path + (i % 2 ? 0.34 : -0.34) + (r() - 0.5) * 0.2, y, 0.34 + r() * 0.1]);
    return g;
  }
  // what the plinth and the grove add round the office (world px), for the cache and the 3D ground texture
  function gardenBox(g, grove) {
    return { x0: (g.x0 - g.y1) * HX - 8, x1: (g.x1 - g.y0) * HX + 8, y0: (g.x0 + g.y0) * HY - ((grove ? 5 : 0) + GZ) * ZU - 10, y1: (g.x1 + g.y1) * HY - (GZ - G_WALL) * ZU + 10 };
  }
  const gPts = (x0, y0, x1, y1, z = GZ) => [P(x0, y0, z), P(x1, y0, z), P(x1, y1, z), P(x0, y1, z)];
  const gPath = (c, pts) => { c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); };
  function gEllipse(c, x, y, r, fill, stroke, lw) {
    const [cx, cy] = P(x, y, GZ);
    c.beginPath(); c.ellipse(cx, cy, r * HX * 1.41, r * HY * 1.41, 0, 0, Math.PI * 2);
    if (fill) { c.fillStyle = fill; c.fill(); }
    if (stroke) { c.strokeStyle = stroke; c.lineWidth = lw || 1; c.stroke(); }
  }
  // the ground: moss, the gravel bed and its raked lines, ripples, stones, the pond, petals, the lanterns' light at night.
  // groundOnly (the 3D texture): no grove, which stands up and belongs to the 2.5D picture only
  function paintGarden(c, w, day, groundOnly) {
    const g = w.garden, W = w.W, H = w.H, r = seeded(`garden-paint-${W}x${H}`), dark = clamp(day.dark, 0, 1), detail = lookDetail(c);
    gardenPlinth(c, g);
    poly(c, gPts(g.x0, g.y0, g.x1, g.y1), '#5b7843', null);
    for (let i = 0; i < (detail ? 900 : 260); i++) {
      const [px, py] = P(g.x0 + r() * (g.x1 - g.x0), g.y0 + r() * (g.y1 - g.y0), GZ), s = 0.6 + r() * 1.4;
      c.fillStyle = r() < 0.55 ? 'rgba(38,66,32,.32)' : 'rgba(160,190,110,.2)';
      c.beginPath(); c.ellipse(px, py, 9 * s, 4 * s, 0, 0, Math.PI * 2); c.fill();
    }
    const bed = gPts(g.gx0, g.gy0, g.gx1, g.gy1);
    poly(c, bed, '#dad3c2', null);
    c.save(); gPath(c, bed); c.clip();
    // raked lines following the walls, a groove and its lit edge
    for (let o = 0.55; o < 6.3; o += 0.42) {
      const p = [P(-o, -o, GZ), P(W + o, -o, GZ), P(W + o, H + o, GZ), P(-o, H + o, GZ)];
      gPath(c, p); c.strokeStyle = 'rgba(140,130,110,.55)'; c.lineWidth = 1.4; c.stroke();
      c.save(); c.translate(0, 1.3); gPath(c, p); c.strokeStyle = 'rgba(255,255,255,.4)'; c.lineWidth = 0.8; c.stroke(); c.restore();
    }
    for (const k of g.rocks) {
      gEllipse(c, k.x, k.y, k.r + 2.3, '#dad3c2');
      for (let d = k.r + 0.35; d < k.r + 2.3; d += 0.42) { gEllipse(c, k.x, k.y, d, null, 'rgba(140,130,110,.55)', 1.4); c.save(); c.translate(0, 1.3); gEllipse(c, k.x, k.y, d, null, 'rgba(255,255,255,.4)', 0.8); c.restore(); }
    }
    c.restore();
    poly(c, bed, null, 'rgba(84,78,66,.6)', 2.4);
    for (const [x, y, s] of g.stones) { gEllipse(c, x + 0.07, y + 0.07, s, 'rgba(40,36,30,.3)'); gEllipse(c, x, y, s, '#8e897f'); gEllipse(c, x - 0.07, y - 0.06, s * 0.58, 'rgba(255,255,255,.17)'); }
    // the koi pond: a stone rim, deep water, lily pads, fish, the sky in it
    const pd = g.pond, [pcx, pcy] = P(pd.x, pd.y, GZ), RX = pd.r * HX * 1.41, RY = pd.r * HY * 1.41;
    gEllipse(c, pd.x, pd.y, pd.r + 0.55, '#7c776d'); gEllipse(c, pd.x - 0.1, pd.y - 0.1, pd.r + 0.4, '#958f84');
    const wg = c.createRadialGradient(pcx - RX * 0.3, pcy - RY * 0.3, 4, pcx, pcy, RX);
    wg.addColorStop(0, mix('#3f8f99', '#1c3b52', dark * 0.6)); wg.addColorStop(1, mix('#17485a', '#0c1c2c', dark * 0.6));
    c.fillStyle = wg; c.beginPath(); c.ellipse(pcx, pcy, RX, RY, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = `rgba(255,255,255,${0.16 + dark * 0.1})`; c.beginPath(); c.ellipse(pcx + RX * 0.25, pcy - RY * 0.35, RX * 0.35, RY * 0.12, 0, 0, Math.PI * 2); c.fill();
    for (const [dx, dy] of [[-0.55, 0.2], [0.42, 0.45], [-0.15, -0.5], [0.6, -0.15]]) { const x = pcx + dx * RX, y = pcy + dy * RY; c.fillStyle = '#4f8a46'; c.beginPath(); c.ellipse(x, y, 13, 6, 0, 0.3, Math.PI * 2); c.lineTo(x, y); c.fill(); c.fillStyle = '#f4b6cc'; c.beginPath(); c.arc(x + 3, y - 2, 2.4, 0, Math.PI * 2); c.fill(); }
    for (const [dx, dy, col, a] of [[-0.3, 0.05, '#ff8a3d', 0.4], [0.15, -0.2, '#ffffff', -0.6], [0.3, 0.25, '#ff6a2f', 1.1], [-0.05, 0.4, '#ffb347', -0.2]]) { c.fillStyle = col; c.beginPath(); c.ellipse(pcx + dx * RX, pcy + dy * RY, 8, 3, a, 0, Math.PI * 2); c.fill(); }
    // petals where the cherries are, a few on the gravel
    const sak = g.trees.filter((t) => t.kind === 'sakura');
    if (sak.length) for (let i = 0; i < (detail ? 1100 : 320); i++) {
      const t = sak[Math.floor(r() * sak.length)], far = r() < 0.2, [px, py] = P(t.x + (r() - 0.5) * (far ? 12 : 6), t.y + (r() - 0.5) * (far ? 10 : 4.5), GZ);
      c.fillStyle = ['#f6c1d4', '#efa3bf', '#fbe0e8'][Math.floor(r() * 3)]; c.beginPath(); c.ellipse(px, py, 2.3, 1.3, r() * 3, 0, Math.PI * 2); c.fill();
    }
    if (foundry()) for (const [x, y] of g.lanterns) lightPool(c, ...P(x, y, GZ), 120, 66, '#ffad35', 0.78);
    if (dark > 0.25) for (const [x, y] of g.lanterns) {
      const [lx, ly] = P(x, y, GZ), R = 2.6 * HX, lg = c.createRadialGradient(lx, ly, 2, lx, ly, R);
      lg.addColorStop(0, `rgba(255,206,130,${0.42 * dark})`); lg.addColorStop(1, 'rgba(255,206,130,0)');
      c.fillStyle = lg; c.save(); c.translate(lx, ly); c.scale(1, 0.5); c.translate(-lx, -ly); c.fillRect(lx - R, ly - R, R * 2, R * 2); c.restore();
    }
    if (!groundOnly) gardenGrove(c, g);
  }
  // the plinth's two front faces: dressed stone courses, fading out below like the tower's base
  function gardenPlinth(c, g) {
    const top = GZ, bot = GZ - G_WALL;
    [{ m: [HX, HY, 0, -ZU, -g.y1 * HX, g.y1 * HY], u0: g.x0, u1: g.x1, tone: 0 }, { m: [-HX, HY, 0, -ZU, g.x1 * HX, g.x1 * HY], u0: g.y0, u1: g.y1, tone: 0.22 }].forEach((f) => {
      c.save(); c.transform(...f.m); c.beginPath(); c.rect(f.u0, bot, f.u1 - f.u0, top - bot); c.clip();
      const r = seeded(`plinth-${f.tone}`);
      c.fillStyle = '#8a8478'; c.fillRect(f.u0, bot, f.u1 - f.u0, top - bot);
      for (let z = top, row = 0; z > bot; z -= 0.42, row++) for (let u = f.u0 - (row % 2) * 0.6; u < f.u1; u += 1.2) { c.fillStyle = mix('#a29c90', '#857f73', r()); c.fillRect(u + 0.03, z - 0.39, 1.14, 0.36); }
      c.fillStyle = '#bdb7aa'; c.fillRect(f.u0, top - 0.1, f.u1 - f.u0, 0.1);
      if (f.tone) { c.fillStyle = `rgba(10,8,14,${f.tone})`; c.fillRect(f.u0, bot, f.u1 - f.u0, top - bot); }
      c.globalCompositeOperation = 'destination-out';
      const fade = c.createLinearGradient(0, top - 0.3, 0, bot); fade.addColorStop(0, 'rgba(0,0,0,0)'); fade.addColorStop(1, 'rgba(0,0,0,1)'); c.fillStyle = fade; c.fillRect(f.u0, bot, f.u1 - f.u0, top - bot);
      c.restore();
    });
  }
  // a band of bamboo along the back edges (painted with the floor, under the walls: 2.5D only)
  function gardenGrove(c, g) {
    const r = seeded('garden-grove'), stalks = [];
    for (let x = g.x0; x < g.x1; x += 0.24) stalks.push([x, g.y0 + 0.3 + r() * 1.4]);
    for (let y = g.y0 + 1.6; y < g.y1; y += 0.24) stalks.push([g.x0 + 0.3 + r() * 1.4, y]);
    stalks.sort((a, b) => a[0] + a[1] - b[0] - b[1]);
    for (const [x, y] of stalks) {
      const h = 3.4 + r() * 1.6, [bx, by] = P(x, y, GZ), ty = by - h * ZU, col = foundry() ? mix('#d6d53f', '#488036', r()) : mix('#6f9a3f', '#3f6a2a', r());
      c.strokeStyle = col; c.lineWidth = 2.4 + r(); c.beginPath(); c.moveTo(bx, by); c.lineTo(bx + 2, ty); c.stroke();
      c.strokeStyle = 'rgba(30,50,20,.5)'; c.lineWidth = 1; for (let k = by - 18; k > ty + 8; k -= 16 + r() * 6) { c.beginPath(); c.moveTo(bx - 1.8, k); c.lineTo(bx + 2.2, k); c.stroke(); }
      for (let k = 0; k < 5; k++) { c.fillStyle = mix('#5f8f3a', '#2f5a25', r()); c.beginPath(); c.ellipse(bx + (r() - 0.5) * 26, ty + 6 + r() * 30, 10 + r() * 6, 2.6, -0.5 + r(), 0, Math.PI * 2); c.fill(); }
    }
  }
  // what stands up: trees, lanterns, rocks, the bridge, the fence (static items, see buildItems)
  function gardenItems(w, key, statics) {
    const g = w.garden, at = (x, y, sub) => key(Math.floor(x), Math.floor(y), sub);
    const stand = (x, y, h, wpx, sub, draw) => { const [bx, by] = P(x, y, GZ); statics.push({ key: at(x, y, sub), el: GZ, garden: true, rect: { x: bx - wpx / 2, y: by - h * ZU - 12, w: wpx, h: h * ZU + 18 }, draw }); };
    for (const t of g.trees) stand(t.x, t.y, 5.4, 220, 5, (c) => drawGardenTree(c, t));
    for (const [x, y] of g.lanterns) stand(x, y, 2.5, 76, 5, (c, ctx) => drawToro(c, x, y, ctx.dark));
    for (const k of g.rocks) stand(k.x, k.y, 1.5, k.r * HX * 3.2 + 24, 4, (c) => drawGardenRock(c, k));
    const pd = g.pond, a = pd.x - pd.r - 0.9, b = pd.x + pd.r + 0.9;
    statics.push({ key: at(pd.x, pd.y + 0.6, 6), el: GZ, garden: true, geo: { wall: [a, pd.y, b, pd.y, 0, 1.5] }, rect: bboxOf([P(a, pd.y - 0.6, GZ), P(b, pd.y + 0.6, GZ), P(a, pd.y, GZ + 1.6), P(b, pd.y + 0.6, GZ + 1.6), P(pd.x, pd.y, GZ + 1.7)], 8, 8), draw: (c) => drawGardenBridge(c, pd, a, b) });
    // a low bamboo fence along the two front edges, a short run at a time (each its own upright plane in 3D)
    const fy = g.y1 - 0.5, fx = g.x1 - 0.5;
    for (let x = g.x0; x < fx; x += 3) { const x2 = Math.min(fx, x + 3); statics.push({ key: at(x, fy, 7), el: GZ, garden: true, geo: { wall: [x, fy, x2, fy, 0, 1.25] }, rect: bboxOf([P(x, fy, GZ), P(x2, fy, GZ), P(x, fy, GZ + 1.3), P(x2, fy, GZ + 1.3)], 6, 6), draw: (c) => drawGardenFence(c, x, fy, x2, fy) }); }
    for (let y = g.y0; y < fy; y += 3) { const y2 = Math.min(fy, y + 3); statics.push({ key: at(fx, y, 7), el: GZ, garden: true, geo: { wall: [fx, y, fx, y2, 0, 1.25] }, rect: bboxOf([P(fx, y, GZ), P(fx, y2, GZ), P(fx, y, GZ + 1.3), P(fx, y2, GZ + 1.3)], 6, 6), draw: (c) => drawGardenFence(c, fx, y, fx, y2) }); }
  }
  function drawGardenTree(c, t) {
    const r = seeded(`gtree${t.x.toFixed(2)},${t.y.toFixed(2)}`), [bx, by] = P(t.x, t.y, GZ);
    c.fillStyle = 'rgba(20,32,18,.24)'; c.beginPath(); c.ellipse(bx + 16, by + 3, 66, 24, 0, 0, Math.PI * 2); c.fill();
    if (t.kind === 'pine') return drawGardenPine(c, bx, by, r);
    const maple = t.kind === 'maple', pal = maple ? ['#a82e1c', '#c8402a', '#e2662f', '#8e2618', '#f08a45']
      : foundry() ? ['#ff9bb8', '#ffced9', '#ef729e', '#bc4675', '#ff9fbd'] : ['#efb1c5', '#f6c8d6', '#e69ab4', '#fbe1e9', '#de88a6'];
    const H = (maple ? 3.7 : 4.1) * ZU * (0.9 + r() * 0.2), tx = bx + 6 + (r() - 0.5) * 10, ty = by - H * 0.62;
    c.lineCap = 'round'; c.strokeStyle = '#4a3428'; c.lineWidth = 10; c.beginPath(); c.moveTo(bx, by); c.quadraticCurveTo(bx - 6, by - H * 0.3, tx, ty); c.stroke();
    c.lineWidth = 4.5; c.beginPath();
    const tips = [];
    for (let i = 0; i < 6; i++) { const a = -Math.PI / 2 + (i - 2.5) * 0.48 + (r() - 0.5) * 0.3, L = 40 + r() * 34, ex = tx + Math.cos(a) * L * 1.25, ey = ty + Math.sin(a) * L * 0.85 - 10; c.moveTo(tx, ty); c.quadraticCurveTo(tx + (ex - tx) * 0.4, ty + (ey - ty) * 0.8, ex, ey); tips.push([ex, ey]); }
    c.stroke();
    c.strokeStyle = 'rgba(255,230,210,.18)'; c.lineWidth = 2.4; c.beginPath(); c.moveTo(bx - 3, by - 2); c.quadraticCurveTo(bx - 9, by - H * 0.3, tx - 3, ty); c.stroke();
    // blossom (or leaf) clouds round the branch tips, then small flowers lit from the top left
    for (const [ex, ey] of tips) { c.fillStyle = shade(pal[3 % pal.length], -0.16); c.beginPath(); c.ellipse(ex, ey + 4, 30 + r() * 10, 20 + r() * 6, 0, 0, Math.PI * 2); c.fill(); }
    const dots = [];
    for (let k = 0; k < 260; k++) { const [ex, ey] = tips[Math.floor(r() * tips.length)], a = r() * Math.PI * 2, d = Math.sqrt(r()); dots.push([ex + Math.cos(a) * d * 36, ey + Math.sin(a) * d * 24, r(), r()]); }
    dots.sort((p, q) => p[1] - q[1]);
    for (const [x, y, u, v] of dots) { const lit = clamp(0.55 - (y - ty) / 120 - (x - tx) / 220, 0, 1); c.fillStyle = shade(pal[Math.floor(u * pal.length)], -0.12 + lit * 0.3); c.beginPath(); c.ellipse(x, y, 4.2 + v * 3, 3 + v * 1.8, u * 3, 0, Math.PI * 2); c.fill(); }
  }
  // a Japanese black pine: a leaning trunk and flat clouds of needles
  function drawGardenPine(c, bx, by, r) {
    const H = 3.9 * ZU, lean = (r() - 0.5) * 50, pts = [[bx, by], [bx + lean * 0.3, by - H * 0.35], [bx + lean, by - H * 0.7], [bx + lean * 0.7, by - H]];
    c.lineCap = 'round'; c.strokeStyle = '#3c2c24'; c.lineWidth = 9; c.beginPath(); c.moveTo(...pts[0]); c.bezierCurveTo(...pts[1], ...pts[2], ...pts[3]); c.stroke();
    const pads = [[0.42, -38, 34], [0.55, 36, 30], [0.72, -22, 32], [0.86, 24, 26], [1.0, 0, 28]];
    for (const [f, dx, w] of pads) {
      const t = f, x = bx + lean * (t < 0.7 ? t * 1.4 : 1 - (t - 0.7)) + dx, y = by - H * t;
      c.strokeStyle = '#3c2c24'; c.lineWidth = 3.5; c.beginPath(); c.moveTo(bx + lean * t, y + 6); c.lineTo(x, y + 4); c.stroke();
      c.fillStyle = '#20402c'; c.beginPath(); c.ellipse(x, y + 4, w, w * 0.36, 0, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#2f5a3a'; c.beginPath(); c.ellipse(x - 2, y, w * 0.92, w * 0.3, 0, 0, Math.PI * 2); c.fill();
      c.fillStyle = 'rgba(160,200,140,.28)'; c.beginPath(); c.ellipse(x - w * 0.25, y - 3, w * 0.45, w * 0.12, 0, 0, Math.PI * 2); c.fill();
    }
  }
  // a stone lantern (tōrō): its windows glow at night
  function drawToro(c, x, y, dark) {
    const z = GZ, lit = foundry() || dark > 0.3;
    if (foundry()) lightPool(c, ...P(x, y, z + 1.5), 36, 40, '#ffae38', 0.75);
    gEllipse(c, x + 0.15, y + 0.15, 0.62, 'rgba(30,26,20,.28)');
    box(c, x - 0.42, y - 0.42, z, 0.84, 0.84, 0.28, G_STONE, null);
    box(c, x - 0.15, y - 0.15, z + 0.28, 0.3, 0.3, 0.86, G_STONE, null);
    box(c, x - 0.5, y - 0.5, z + 1.14, 1, 1, 0.12, G_STONE, null);
    box(c, x - 0.35, y - 0.35, z + 1.26, 0.7, 0.7, 0.5, G_STONE, null);
    const win = foundry() ? '#fffad1' : lit ? '#ffd27a' : '#3a3731';
    quad(c, [x - 0.17, y + 0.35, z + 1.34], [x + 0.17, y + 0.35, z + 1.34], [x + 0.17, y + 0.35, z + 1.68], [x - 0.17, y + 0.35, z + 1.68], win, null);
    quad(c, [x + 0.35, y - 0.17, z + 1.34], [x + 0.35, y + 0.17, z + 1.34], [x + 0.35, y + 0.17, z + 1.68], [x + 0.35, y - 0.17, z + 1.68], lit ? '#f2b85a' : '#33302b', null);
    box(c, x - 0.64, y - 0.64, z + 1.76, 1.28, 1.28, 0.1, G_STONE, null);
    const ap = P(x, y, z + 2.24);
    poly(c, [P(x - 0.62, y + 0.62, z + 1.86), P(x + 0.62, y + 0.62, z + 1.86), ap], '#99958a', null);
    poly(c, [P(x + 0.62, y + 0.62, z + 1.86), P(x + 0.62, y - 0.62, z + 1.86), ap], '#7d796f', null);
    c.fillStyle = '#8f8b80'; c.beginPath(); c.arc(ap[0], ap[1] - 3, 3.4, 0, Math.PI * 2); c.fill();
    if (foundry()) {
      const [lx, ly] = P(x, y, z + 1.5);
      lightPool(c, lx, ly + 4, 37, 32, '#ff951c', 0.89);
      c.fillStyle = '#fffed5'; c.fillRect(lx - 9, ly - 4, 18, 14);
    } else if (lit) { const [gx, gy] = P(x, y, z + 1.5), gg = c.createRadialGradient(gx, gy, 1, gx, gy, 34); gg.addColorStop(0, `rgba(255,214,140,${0.55 * dark})`); gg.addColorStop(1, 'rgba(255,214,140,0)'); c.fillStyle = gg; c.fillRect(gx - 34, gy - 34, 68, 68); }
  }
  function drawGardenRock(c, k) {
    const [x, y] = P(k.x, k.y, GZ), s = k.r * HX;
    c.fillStyle = 'rgba(30,26,20,.25)'; c.beginPath(); c.ellipse(x + 8, y + 3, s * 1.2, s * 0.5, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#6f6b64'; c.beginPath(); c.ellipse(x, y - s * 0.22, s, s * 0.62, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#8d8981'; c.beginPath(); c.ellipse(x - s * 0.2, y - s * 0.46, s * 0.66, s * 0.4, -0.2, 0, Math.PI * 2); c.fill();
    c.fillStyle = 'rgba(255,255,255,.16)'; c.beginPath(); c.ellipse(x - s * 0.34, y - s * 0.62, s * 0.3, s * 0.13, -0.3, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#5c7a42'; c.beginPath(); c.ellipse(x + s * 0.12, y - s * 0.74, s * 0.38, s * 0.14, 0.1, 0, Math.PI * 2); c.fill();
  }
  // the arched red bridge across the pond, along x
  function drawGardenBridge(c, pd, a, b) {
    const N = 14, y0 = pd.y - 0.55, y1 = pd.y + 0.55, h = (t) => GZ + 0.12 + 0.95 * Math.sin(Math.PI * t), X = (t) => a + (b - a) * t;
    for (let i = 0; i < N; i++) {
      const t0 = i / N, t1 = (i + 1) / N;
      quad(c, [X(t0), y1, h(t0) - 0.14], [X(t1), y1, h(t1) - 0.14], [X(t1), y1, h(t1)], [X(t0), y1, h(t0)], '#7a2a1f', null);
      quad(c, [X(t0), y0, h(t0)], [X(t1), y0, h(t1)], [X(t1), y1, h(t1)], [X(t0), y1, h(t0)], i % 2 ? '#b2442f' : '#a83f2b', 'rgba(60,20,14,.35)');
    }
    for (const yy of [y0, y1]) {
      c.strokeStyle = '#c4452f'; c.lineWidth = 2.6;
      for (let k = 0; k <= 6; k++) { const t = k / 6, p = P(X(t), yy, h(t)), q = P(X(t), yy, h(t) + 0.5); c.beginPath(); c.moveTo(...p); c.lineTo(...q); c.stroke(); }
      c.lineWidth = 3; c.beginPath(); for (let k = 0; k <= 20; k++) { const t = k / 20, p = P(X(t), yy, h(t) + 0.5); if (k) c.lineTo(...p); else c.moveTo(...p); } c.stroke();
    }
  }
  function drawGardenFence(c, ax, ay, bx, by) {
    const L = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.round(L / 0.16));
    for (let i = 0; i <= n; i++) {
      const t = i / n, x = ax + (bx - ax) * t, y = ay + (by - ay) * t, p = P(x, y, GZ), q = P(x, y, GZ + 1.18 + (i % 3 === 0 ? 0.06 : 0));
      c.strokeStyle = i % 2 ? '#b8a46a' : '#a48f58'; c.lineWidth = 3.4; c.beginPath(); c.moveTo(...p); c.lineTo(...q); c.stroke();
    }
    c.strokeStyle = '#5e4e2c'; c.lineWidth = 2.4;
    for (const z of [0.35, 0.95]) { c.beginPath(); c.moveTo(...P(ax, ay, GZ + z)); c.lineTo(...P(bx, by, GZ + z)); c.stroke(); }
  }
  function drawTower(c, w, day) {
    if (LOOK) return drawLookBase(c, w);
    const top = -SLAB, bot = -SLAB - TOWER_DEEP, floorH = 0.9, crown = 0.3;
    const faces = [
      { m: [HX, HY, 0, -ZU, -w.H * HX, w.H * HY], len: w.W, tone: 0, seed: 's' }, // south face (y = H)
      { m: [-HX, HY, 0, -ZU, w.W * HX, w.W * HY], len: w.H, tone: -0.18, seed: 'e' }, // east face (x = W), away from the sun
    ];
    const tint = tintFor(day);
    const night = day.dark > 0.3;
    const sky = windowArt(day);
    const R = (u, z, ww, hh, col) => { c.fillStyle = col; c.fillRect(u, z, ww, hh); };
    for (const f of faces) {
      const T = (hex, k = 0.88) => shade(tint(hex, k), f.tone);
      c.save();
      c.transform(...f.m);
      c.save(); c.beginPath(); c.rect(0, bot, f.len, TOWER_DEEP); c.clip();
      const g = c.createLinearGradient(0, top, 0, bot);
      g.addColorStop(0, T('#cfe6f7')); g.addColorStop(0.45, T('#8fb7de')); g.addColorStop(1, T('#4c6f99'));
      R(0, bot, f.len, TOWER_DEEP, g);
      // the painted sky mirrored in the glass, copies alternating with mirror images so no join shows
      if (sky) {
        const { pic } = sky, iw = pic.naturalWidth, sy0 = pic.naturalHeight * sky.y0, sh = pic.naturalHeight * (sky.y1 - sky.y0);
        const wU = (TOWER_DEEP * ZU / Math.hypot(HX, HY)) * (iw / sh);
        c.globalAlpha = night ? 0.3 : 0.42;
        for (let i = 0, u = f.tone ? -wU * 0.35 : 0; u < f.len; i++, u += wU) {
          c.save(); c.translate(i % 2 ? u + wU : u, top); c.scale(i % 2 ? -1 : 1, -1); c.drawImage(pic, 0, sy0, iw, sh, 0, 0, wU, TOWER_DEEP); c.restore();
        }
        c.globalAlpha = 1;
      }
      // one pane per tile per floor: warm lights at night, a few lowered blinds by day
      for (let z = top - crown, k = 0; z - floorH > bot - floorH; z -= floorH, k++) {
        for (let u = 0; u < f.len; u++) {
          const h = hash(f.seed + u * 7 + k * 131);
          if (night ? h % 3 === 0 : h % 9 === 0) R(u + 0.05, z - floorH + 0.12, 0.9, floorH - 0.2, night ? 'rgba(255,208,140,.62)' : 'rgba(28,46,76,.16)');
        }
      }
      // long diagonal glints across the glass
      c.fillStyle = `rgba(255,255,255,${night ? 0.04 : 0.13})`;
      for (let u = 1; u < f.len + 5; u += 5.5) { c.beginPath(); c.moveTo(u, top); c.lineTo(u + 1.1, top); c.lineTo(u - 2.3, bot); c.lineTo(u - 3.4, bot); c.closePath(); c.fill(); }
      // silver floor bands and mullions
      for (let z = top - crown; z > bot; z -= floorH) { R(0, z - 0.1, f.len, 0.1, T('#e3e8ef', 0.85)); R(0, z - 0.12, f.len, 0.02, 'rgba(30,40,60,.25)'); }
      for (let u = 0; u <= f.len; u++) { R(u - 0.03, bot, 0.06, TOWER_DEEP - crown, T('#d5dce6', 0.85)); R(u + 0.012, bot, 0.014, TOWER_DEEP - crown, 'rgba(255,255,255,.45)'); }
      c.restore();
      // the parapet under the floor slab: a white band with a sky-blue line
      R(0, top - crown, f.len, crown, T('#f2f4f7', 0.9));
      R(0, top - crown, f.len, 0.03, T('#7cc3f0', 0.8));
      c.restore();
    }
    // a bank of cloud round the lower tiers, so the podium seems to rise out of the cloud sea
    const rnd = seeded('tower-clouds');
    const tone = cloudTone(day);
    const puff = (x, y, r) => { c.beginPath(); c.ellipse(x, y, r, r * 0.42, 0, 0, Math.PI * 2); c.fill(); };
    const base = (u, wall) => (wall ? P(u, w.H, bot + 0.55) : P(w.W, u, bot + 0.55));
    for (const [wall, len] of [[1, w.W], [0, w.H]]) {
      for (let u = 0; u <= len; u += 0.7) {
        const [x, y] = base(u, wall);
        const a = [(rnd() - 0.5) * 20, 10 + rnd() * 14, 30 + rnd() * 26], b = [(rnd() - 0.5) * 16, 22 + rnd() * 12, 24 + rnd() * 22];
        c.fillStyle = rgba(tone.sh, 0.8); puff(x + a[0], y + a[1], a[2]);
        c.fillStyle = rgba(tone.base, 0.96); puff(x + b[0], y + b[1], b[2]);
        c.fillStyle = rgba(tone.hi, 0.7); puff(x + b[0] - b[2] * 0.15, y + b[1] - b[2] * 0.18, b[2] * 0.55);
      }
    }
  }

  // Screen-space backdrop: a heavenly sky with sun rays, the peaks of Olympus, floating shrines and a sea of cloud below.
  // wx (weather) only shifts colours here; the moving parts live in the CSS layer above (see setWeather).
  // Painted art from public/art (listed by /api/art). Each piece replaces part of the vector scene once its file exists.
  const ART = { list: {}, img: {}, onload: null };
  function loadArtList() {
    // every picture starts loading at once (a sky asked for only when first drawn arrived seconds late on a slow start)
    return fetch('/api/art').then((r) => (r.ok ? r.json() : {})).then((j) => { ART.list = j.files || {}; for (const k of Object.keys(ART.list)) art(k); }).catch(() => {});
  }
  function art(name) {
    const url = ART.list[name];
    if (!url) return null;
    let im = ART.img[name];
    // a picture that failed to load is asked for again, up to 3 times (seen once in a test: the vector sky came back after switching floors)
    const retry = im && im.dataset.src === url && im.dataset.retry === '1';
    if (!im || im.dataset.src !== url || retry) {
      const tries = retry ? Number(im.dataset.tries) + 1 : 0;
      im = ART.img[name] = new Image();
      im.dataset.src = url;
      im.dataset.tries = String(tries);
      im.onload = () => { if (ART.onload) ART.onload(name); };
      im.onerror = () => { if (tries < 3) setTimeout(() => { im.dataset.retry = '1'; if (ART.onload) ART.onload(name); }, 1500 * (tries + 1)); };
      im.src = url;
    }
    return im.complete && im.naturalWidth ? im : null;
  }
  // the painted sky: the picture for this hour and weather, or the day sky tinted to match while that one is missing
  function drawSkyArt(c, W, H, day, wx) {
    const want = day.dark > 0.5 ? 'sky-night' : wx === 'storm' ? 'sky-storm' : wx === 'mist' ? 'sky-mist' : day.dusk > 0.45 ? 'sky-dusk' : 'sky-day';
    const own = art(want), pic = own || art('sky-day');
    if (!pic) {
      if (!ART.list['sky-day'] && !ART.list[want]) return false;
      // the painted sky is still on its way: a plain sky in its colours, not the old vector heavens flashing in between
      const g = c.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, day.skyTop); g.addColorStop(1, day.skyBot);
      c.fillStyle = g; c.fillRect(0, 0, W, H);
      return true;
    }
    const k = Math.max(W / pic.naturalWidth, H / pic.naturalHeight);
    const dw = pic.naturalWidth * k, dh = pic.naturalHeight * k;
    c.drawImage(pic, (W - dw) / 2, (H - dh) / 2, dw, dh);
    if (own && want !== 'sky-day') return true;
    const tint = (col, a, op) => { c.save(); c.globalCompositeOperation = op; c.globalAlpha = a; c.fillStyle = col; c.fillRect(0, 0, W, H); c.restore(); };
    if (day.dusk > 0.05 && day.dark <= 0.5) { tint('#ff9a6a', day.dusk * 0.55, 'multiply'); tint('#ffb070', day.dusk * 0.25, 'screen'); }
    if (day.dark > 0.05) tint('#1a2350', Math.min(0.85, day.dark), 'multiply');
    if (wx === 'storm') tint('#5a5f78', 0.6, 'multiply');
    if (wx === 'mist') tint('#eef0f6', 0.35, 'source-over');
    return true;
  }
  // sunlight in long soft shafts: the sun stands upper right (north-east), so it comes in through the north glass and slants
  // down into the rooms. World space, drawn once into the static cache with 'screen' so it brightens like light.
  function drawShafts(c, w, sun, dusk) {
    if (w.ring) return;
    const HI = WALL_H - 0.25, D = 4.4, col = dusk > 0.4 ? '255,190,130' : '255,244,214';
    const rnd = seeded('shafts');
    c.save();
    c.globalCompositeOperation = 'screen';
    for (let u = 0.4 + rnd(); u < w.W - 1.2; u += 1.5 + rnd() * 1.6) {
      const wd = 0.45 + rnd() * 0.8, a = (0.3 + rnd() * 0.2) * sun;
      const t1 = P(u, 0, HI), t2 = P(u + wd, 0, HI), b2 = P(u + wd + 1.1, D, 0), b1 = P(u + 1.1, D, 0);
      const top = P(u + wd / 2, 0, HI), bot = P(u + wd / 2 + 1.1, D, 0);
      const gr = c.createLinearGradient(top[0], top[1], bot[0], bot[1]);
      gr.addColorStop(0, `rgba(${col},${a})`);
      gr.addColorStop(0.55, `rgba(${col},${a * 0.6})`);
      gr.addColorStop(1, `rgba(${col},0)`);
      c.fillStyle = gr;
      c.beginPath(); c.moveTo(t1[0], t1[1]); c.lineTo(t2[0], t2[1]); c.lineTo(b2[0], b2[1]); c.lineTo(b1[0], b1[1]); c.closePath(); c.fill();
    }
    c.restore();
  }
  // the view through the outer glass: a painted panorama (view-day / view-night), else the band of the painted sky
  // with the clouds and the city. Copies alternate with mirror images, so no join ever shows.
  function windowArt(day) {
    const night = day.dark > 0.5;
    const view = art(night ? 'view-night' : 'view-day');
    if (view) return { pic: view, y0: 0, y1: 1 };
    const sky = art(night ? 'sky-night' : day.dusk > 0.45 ? 'sky-dusk' : 'sky-day') || art('sky-day');
    return sky ? { pic: sky, y0: 0.3, y1: 0.92 } : null;
  }
  function paintWindowArt(c, a, wall, len, lo, hi) {
    const { pic } = a, iw = pic.naturalWidth, sy = pic.naturalHeight * a.y0, sh = pic.naturalHeight * (a.y1 - a.y0);
    c.save();
    c.transform(wall === 'north' ? HX : -HX, HY, 0, -ZU, 0, 0);     // wall space: u along the wall, z up
    const span = hi - lo + 0.5;                                      // a bit taller than the glass
    const wU = (span * ZU / Math.hypot(HX, HY)) * (iw / sh);         // keep the picture's proportions on screen
    const start = wall === 'north' ? 0 : -wU * 0.4;                  // the two walls don't begin on the same copy
    for (let i = 0, u = start; u < len + 0.5; i++, u += wU) {
      c.save();
      c.translate(i % 2 ? u + wU : u, hi + 0.25);
      c.scale(i % 2 ? -1 : 1, -1);
      c.drawImage(pic, 0, sy, iw, sh, 0, 0, wU, span);
      c.restore();
    }
    c.restore();
  }
  // painted floors (public/art/floor-*.png seen from straight above), laid as one repeating pattern per kind of floor
  const FLOOR_ART = { grass: 'floor-grass', turf: 'floor-turf', temple: 'floor-marble', checker: 'floor-cafe', tile: 'floor-tile' };
  // how many tiles one picture covers: wood pictures hold ~20 boards, so 6 tiles keeps ~3 boards per tile like the drawn floor
  // (sized to the pictures made for it: grass has ~10 stripes, the cafe 8 checks, marble and tile 4 squares, stone ~3 slabs)
  const FLOOR_TILES = { 'floor-oak': 6, 'floor-walnut': 6, 'floor-turf': 10, 'floor-grass': 10, 'floor-cafe': 4, 'floor-marble': 4, 'floor-tile': 4, 'floor-stone': 6 };
  function floorArtKey(t) {
    if (t.floor === 'carpet' || t.floor === 'wood') {
      const z = t.zone;
      if (z && (z.kind === 'boss' || z.kind === 'game' || z.kind === 'relax')) return art('floor-walnut') ? 'floor-walnut' : null;
      if (t.floor === 'carpet' && art('floor-carpet')) return 'floor-carpet';
      return art('floor-oak') ? 'floor-oak' : null;
    }
    const k = FLOOR_ART[t.floor] || 'floor-stone';
    return art(k) ? k : null;
  }
  function fillFloorArt(c, groups, tints) {
    c.save();
    c.transform(HX, HY, -HX, HY, 0, 0);                             // floor space: one unit = one tile
    for (const [key, tiles] of groups) {
      const pic = art(key), pat = c.createPattern(pic, 'repeat');
      const n = FLOOR_TILES[key] || 3;
      pat.setTransform(new DOMMatrix().scale(n / pic.naturalWidth, n / pic.naturalHeight));
      c.beginPath();
      for (const [x, y] of tiles) c.rect(x, y, 1, 1);                // one path, so neighbouring tiles leave no seams
      c.fillStyle = pat;
      c.fill();
    }
    for (const [col, tiles] of tints) {                              // departments keep a hint of their colour
      c.beginPath();
      for (const [x, y] of tiles) c.rect(x, y, 1, 1);
      c.fillStyle = rgba(col, 0.1);
      c.fill();
    }
    c.restore();
  }

  function drawBackdrop(c, W, H, day, wx = 'clear') {
    if (LOOK) return drawLookBackdrop(c, W, H, day, wx);
    if (drawSkyArt(c, W, H, day, wx)) return true;
    const horizon = H * 0.56, S = Math.min(W, H);
    const gloom = wx === 'storm' ? 0.55 : 0, veil = wx === 'mist' ? 0.4 : 0;
    const top = mix(day.skyTop, '#4a4f70', gloom * (1 - day.dark * 0.5)), low = mix(mix(day.skyBot, '#8a8ea8', gloom * (1 - day.dark * 0.6)), '#eef0f6', veil * (1 - day.dark));
    const sky = c.createLinearGradient(0, 0, 0, horizon);
    sky.addColorStop(0, shade(top, -0.12));
    sky.addColorStop(0.6, mix(top, low, 0.55));
    sky.addColorStop(1, low);
    c.fillStyle = sky;
    c.fillRect(0, 0, W, H);
    if (day.dark > 0.3) {
      const rnd = seeded('stars'), a = (day.dark - 0.3) / 0.7 * (1 - gloom * 0.8);
      c.fillStyle = `rgba(255,255,255,${0.75 * a})`;
      for (let i = 0; i < 160; i++) { const x = rnd() * W, y = rnd() * horizon * 0.9, r = rnd() < 0.12 ? 1.6 : 0.9; c.fillRect(x, y, r, r); }
      for (let i = 0; i < 9; i++) {
        const x = rnd() * W, y = rnd() * horizon * 0.6, g = c.createRadialGradient(x, y, 0, x, y, 7);
        g.addColorStop(0, `rgba(255,240,200,${0.9 * a})`); g.addColorStop(1, 'rgba(255,240,200,0)');
        c.fillStyle = g; c.fillRect(x - 7, y - 7, 14, 14);
      }
    }
    // sun by day, moon by night, with a wide heavenly halo and rays fanning down over the clouds
    const sx = W * 0.78, sy = H * 0.17, R = S * 0.05, moon = day.dark > 0.5;
    const glow = c.createRadialGradient(sx, sy, 0, sx, sy, R * 7);
    glow.addColorStop(0, moon ? 'rgba(220,230,255,.35)' : `rgba(255,244,206,${0.85 - gloom})`);
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = glow;
    c.fillRect(sx - R * 7, sy - R * 7, R * 14, R * 14);
    const rayA = (1 - day.dark) * (wx === 'clear' ? 0.16 : wx === 'mist' ? 0.1 : 0.03);
    if (rayA > 0.01) {
      const rnd = seeded('rays'), len = Math.hypot(W, H);
      for (let i = 0; i < 9; i++) {
        const a = Math.PI * (0.35 + i * 0.09 + (rnd() - 0.5) * 0.04), sp = 0.02 + rnd() * 0.03;
        const g = c.createRadialGradient(sx, sy, R, sx, sy, len * 0.75);
        g.addColorStop(0, `rgba(255,246,214,${rayA})`); g.addColorStop(1, 'rgba(255,246,214,0)');
        c.fillStyle = g; c.beginPath(); c.moveTo(sx, sy);
        c.lineTo(sx + Math.cos(a - sp) * len, sy + Math.sin(a - sp) * len); c.lineTo(sx + Math.cos(a + sp) * len, sy + Math.sin(a + sp) * len); c.closePath(); c.fill();
      }
    }
    c.fillStyle = moon ? '#e8ecf6' : mix(mix('#fffbea', '#ffc46b', day.dusk), '#d8dae6', gloom);
    c.beginPath(); c.arc(sx, sy, R * (moon ? 0.55 : 0.75), 0, Math.PI * 2); c.fill();
    // a faint rainbow over the cloud sea on a clear day
    const bow = (1 - day.dark) * (1 - day.dusk) * (wx === 'clear' ? 0.13 : 0);
    if (bow > 0.02) {
      c.lineWidth = S * 0.012;
      ['#ff5a5a', '#ffa64a', '#ffe45a', '#6ee07a', '#5ab4ff', '#9a7aff'].forEach((col, i) => {
        c.strokeStyle = rgba(col, bow); c.beginPath(); c.arc(W * 0.22, horizon + H * 0.2, S * 0.5 - i * c.lineWidth, Math.PI * 1.08, Math.PI * 1.62); c.stroke();
      });
    }

    const tone = cloudTone(day, gloom);
    const wisp = (rnd, x, y, s, a) => {
      c.fillStyle = rgba(tone.base, a);
      for (let i = 0; i < 6; i++) { c.beginPath(); c.ellipse(x + (rnd() - 0.5) * s * 2.4, y + (rnd() - 0.5) * s * 0.3, s * (0.5 + rnd() * 0.7), s * (0.12 + rnd() * 0.12), 0, 0, Math.PI * 2); c.fill(); }
    };
    let rnd = seeded('high-clouds');
    for (let i = 0; i < 6; i++) wisp(rnd, rnd() * W, H * (0.06 + rnd() * 0.36), S * (0.06 + rnd() * 0.06), 0.3 + veil * 0.3);

    // from here on we work in a z-up space with the screen bottom at 0
    c.save();
    c.translate(0, H);
    c.scale(1, -1);
    const zh = H - horizon;
    // far ranges at the horizon, then the massif of Olympus with its golden temple on the summit
    const range = (k, z0, n, hMin, hMax, haze, seed) => {
      const r2 = seeded(seed);
      c.save(); c.scale(k, k);
      for (let u = -1, i = 0; u < W / k + 1; i++) { const w = (W / k / n) * (0.9 + r2() * 1.2); paintPeak(c, { u, w, h: hMin + r2() * (hMax - hMin), seed: `${seed}${i}` }, z0 / k, day, haze); u += w * (0.5 + r2() * 0.3); }
      c.restore();
    };
    range(H / 9, zh - H * 0.06, 7, 0.5, 1.0, 0.62 + veil * 0.2, 'far-range');
    const k = H / 5.5;
    c.save(); c.scale(k, k);
    paintPeak(c, { u: (W * 0.18) / k, w: 3.1, h: 1.1, seed: 'olympus-w' }, (zh - H * 0.04) / k, day, 0.38 + veil * 0.2);
    paintPeak(c, { u: (W * 0.42) / k, w: 2.8, h: 0.95, seed: 'olympus-e' }, (zh - H * 0.04) / k, day, 0.38 + veil * 0.2);
    paintPeak(c, { u: (W * 0.27) / k, w: 3.6, h: 1.72, seed: 'olympus', crown: true }, (zh - H * 0.05) / k, day, 0.22 + veil * 0.25);
    c.restore();

    // the sea of cloud: rows grow larger and brighter as they come nearer, painted back to front
    c.fillStyle = tone.sh;
    c.fillRect(0, 0, W, zh + H * 0.02);
    rnd = seeded('cloud-sea');
    const rows = 7;
    const isles = [
      { x: W * 0.06, z: H * 0.35, s: S * 0.15, kind: 'temple', cols: 6, after: 2 },
      { x: W * 0.62, z: H * 0.29, s: S * 0.1, kind: 'tholos', cols: 5, after: 3 },
      { x: W * 0.88, z: H * 0.4, s: S * 0.075, kind: 'ruin', cols: 4, after: 1 },
    ];
    for (let i = 0; i < rows; i++) {
      const t = i / (rows - 1);
      cloudBank(c, rnd, -20, W + 20, zh + H * 0.03 - t * zh * 0.95, S * (0.035 + t * t * 0.12), tone, 0.85);
      for (const s of isles) if (s.after === i) {
        c.save(); c.translate(s.x, s.z); c.scale(s.s, s.s);
        paintIsle(c, { u: 0, w: 1, z: 0, kind: s.kind, cols: s.cols, seed: `isle${s.x | 0}` }, 0, day, tone);
        c.restore();
      }
    }
    c.restore();
    if (veil) { c.fillStyle = `rgba(238,240,248,${veil * 0.35 * (1 - day.dark * 0.6)})`; c.fillRect(0, 0, W, H); }
  }

  function drawSlab(c, w) {
    const z = -SLAB;
    if (LOOK) { quad(c, [0, w.H, 0], [w.W, w.H, 0], [w.W, w.H, z], [0, w.H, z], LOOK.face.back, LOOK.face.line); quad(c, [w.W, 0, 0], [w.W, w.H, 0], [w.W, w.H, z], [w.W, 0, z], LOOK.face.left, LOOK.face.line); quad(c, [0, w.H, z * 0.12], [w.W, w.H, z * 0.12], [w.W, w.H, 0], [0, w.H, 0], LOOK.face.top, null); quad(c, [w.W, 0, z * 0.12], [w.W, w.H, z * 0.12], [w.W, w.H, 0], [w.W, 0, 0], shade(LOOK.face.top, -0.14), null); return; }
    quad(c, [0, w.H, 0], [w.W, w.H, 0], [w.W, w.H, z], [0, w.H, z], '#e6eaf0', 'rgba(60,70,90,.35)');
    quad(c, [w.W, 0, 0], [w.W, w.H, 0], [w.W, w.H, z], [w.W, 0, z], '#c9d0da', 'rgba(60,70,90,.35)');
    quad(c, [0, w.H, z * 0.35], [w.W, w.H, z * 0.35], [w.W, w.H, z * 0.25], [0, w.H, z * 0.25], 'rgba(255,255,255,.18)', null);
  }

  function drawOuterWalls(c, w, day, t) {
    void t;
    if (LOOK) return drawLookWalls(c, w, day);
    const WH = w.atrium ? w.top - 0.4 : WALL_H, LO = 0.12, HI = WH - 0.2;            // glass from just above the floor to just under the ceiling
    quad(c, [0, 0, 0], [w.W, 0, 0], [w.W, 0, WH], [0, 0, WH], '#e4dccf', null);
    quad(c, [0, 0, 0], [0, w.H, 0], [0, w.H, WH], [0, 0, WH], '#d6ccbc', null);
    const win = (wall, len) => {
      const F = wall === 'north' ? (u, z) => P(u, 0, z) : (u, z) => P(0, u, z);
      const sky = wall === 'north' ? w.skyline.north : w.skyline.west;
      c.save();
      c.beginPath();
      const pane = [F(0, LO), F(len, LO), F(len, HI), F(0, HI)];
      c.moveTo(pane[0][0], pane[0][1]); for (let j = 1; j < 4; j++) c.lineTo(pane[j][0], pane[j][1]); c.closePath();
      c.clip();
      const [, top] = F(0, WH); const [, bot] = F(len, 0);
      const [, tTop] = F(len, WH); const [, bTop] = F(0, 0);
      const painted = windowArt(day);
      if (painted) paintWindowArt(c, painted, wall, len, LO, HI);
      else {
      const g = c.createLinearGradient(0, Math.min(top, tTop), 0, Math.max(bot, bTop));
      g.addColorStop(0, day.skyTop); g.addColorStop(1, day.skyBot);
      poly(c, [F(-1, -1), F(len + 1, -1), F(len + 1, WH + 1), F(-1, WH + 1)], g, null);
      const [mx, my] = F(len * 0.72, WH - 0.75);
      if (wall === 'north') {
        c.fillStyle = day.dark > 0.5 ? 'rgba(245,240,210,.9)' : 'rgba(255,240,190,.75)';
        c.beginPath(); c.arc(mx, my, day.dark > 0.5 ? 9 : 14, 0, Math.PI * 2); c.fill();
      }
      // far snowy peaks, a sea of cloud, and isles carrying shrines floating over it
      const tone = cloudTone(day), rnd = seeded(`${wall}-sea`);
      c.save();
      c.transform(wall === 'north' ? HX : -HX, HY, 0, -ZU, 0, 0);
      for (const p of sky.peaks) paintPeak(c, p, LO + 0.2, day, p.crown ? 0.2 : 0.5);
      c.fillStyle = tone.sh; c.fillRect(-1, LO - 1, len + 2, 1.55);
      cloudBank(c, rnd, -0.5, len + 0.5, LO + 0.5, 0.22, tone);
      for (const s of sky.isles) paintIsle(c, s, LO + 0.3, day, tone);
      cloudBank(c, rnd, -0.5, len + 0.5, LO + 0.22, 0.3, tone);
      cloudBank(c, rnd, -0.5, len + 0.5, LO - 0.05, 0.36, tone);
      c.restore();
      }
      // the window itself: a cool tint and diagonal reflections
      poly(c, pane, `rgba(120,170,215,${0.1 + day.dark * 0.05})`, null);
      c.globalAlpha = 0.09 * (1 - day.dark * 0.7);
      for (let i = 0; i < len; i += 1.6) poly(c, [F(i + 0.1, LO), F(i + 0.5, LO), F(i + 1.3, HI), F(i + 0.9, HI)], '#ffffff', null);
      c.globalAlpha = 1;
      c.restore();
      // slim silver mullions, one per tile, and a thin transom
      for (let i = 0; i <= len; i++) {
        poly(c, [F(i - 0.025, LO), F(i + 0.025, LO), F(i + 0.025, HI), F(i - 0.025, HI)], '#b4bcc9', null);
        const a = F(i + 0.025, LO), b = F(i + 0.025, HI);
        c.strokeStyle = 'rgba(255,255,255,.6)'; c.lineWidth = 0.8; c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke();
      }
      for (const tz of w.atrium ? [ATRIUM.EL[1] + 0.06, ATRIUM.EL[0] + 0.06, ATRIUM.EL[0] + 2.18] : [2.18]) poly(c, [F(0, tz), F(len, tz), F(len, tz + 0.03), F(0, tz + 0.03)], '#b4bcc9', null);
      // sill, ceiling band
      poly(c, [F(0, 0), F(len, 0), F(len, LO), F(0, LO)], '#8d96a6', 'rgba(40,46,60,.35)');
      poly(c, [F(0, LO - 0.02), F(len, LO - 0.02), F(len, LO), F(0, LO)], 'rgba(255,255,255,.25)', null);
      poly(c, [F(0, HI), F(len, HI), F(len, WH), F(0, WH)], wall === 'north' ? '#ebe4d8' : '#ddd4c5', 'rgba(60,50,60,.25)');
      poly(c, [F(0, HI), F(len, HI), F(len, HI + 0.04), F(0, HI + 0.04)], '#9aa3b2', null);
      const ivy = seeded(`ivy-${wall}`);
      for (let u = 0; u < len; u += 2) vine(c, swagPts(F, u, Math.min(len, u + 2), HI - 0.02, 0.2), ivy, { flowers: 0.08 });
      for (let u = 0.3; u < len; u += 0.7 + ivy() * 1.4) if (ivy() < 0.65) vine(c, strandPts(F, u, HI - 0.08, 0.35 + ivy() * 1.3, ivy), ivy, { flowers: 0.05 });
      for (let u = 0.6 + ivy() * 2; u < len; u += 2.5 + ivy() * 3) vine(c, climbPts(F, u, LO, 0.5 + ivy() * 0.9, ivy), ivy, { flowers: 0.06 });
    };
    win('north', w.W);
    if (w.atrium) drawTurfWall(c, w, WH); else win('west', w.H);
    quad(c, [0, -0.18, WH], [w.W, -0.18, WH], [w.W, 0, WH], [0, 0, WH], '#f3eee6', 'rgba(60,50,60,.3)');
    quad(c, [-0.18, -0.18, WH], [0, -0.18, WH], [0, w.H, WH], [-0.18, w.H, WH], '#f3eee6', 'rgba(60,50,60,.3)');
  }

  // a ring of warm LEDs floating over the atrium on three thin wires
  function drawHalo(c, hx, hy, hz, r, top) {
    const ring = (rr, z) => { const a = []; for (let i = 0; i <= 64; i++) { const t = (i / 64) * Math.PI * 2; a.push(P(hx + rr * Math.cos(t), hy + rr * Math.sin(t), z)); } return a; };
    const path = (pts) => { c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); };
    c.strokeStyle = 'rgba(70,76,88,.45)'; c.lineWidth = 0.8;
    for (const a of [0.4, 2.5, 4.6]) { const [x0, y0] = P(hx + r * Math.cos(a), hy + r * Math.sin(a), hz), [x1, y1] = P(hx + r * Math.cos(a), hy + r * Math.sin(a), top); c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); }
    c.save();
    c.shadowColor = 'rgba(255,226,150,.9)'; c.shadowBlur = 12;
    c.strokeStyle = '#ffd36b'; c.lineWidth = 4; path(ring(r, hz)); c.stroke();
    c.shadowBlur = 0;
    c.strokeStyle = 'rgba(255,255,255,.9)'; c.lineWidth = 1.2; path(ring(r, hz + 0.04)); c.stroke();
    c.strokeStyle = 'rgba(214,220,230,.9)'; c.lineWidth = 1.4; path(ring(r - 0.12, hz - 0.05)); c.stroke();
    c.restore();
  }
  // the atrium's west wall: artificial turf in panels, a white frame, and the office's name in big letters near the front
  function drawTurfWall(c, w, WH) {
    const F = (u, z) => P(0, u, z), len = w.H, rnd = seeded('turfwall');
    const [, gTop] = F(len, WH), [, gBot] = F(len, 0);
    const g = c.createLinearGradient(0, gTop, 0, gBot);
    g.addColorStop(0, '#6cbf4c'); g.addColorStop(0.55, '#55a83b'); g.addColorStop(1, '#3f8a2c');
    poly(c, [F(0, 0), F(len, 0), F(len, WH), F(0, WH)], g, null);
    // blades: short strokes leaning a little, three greens
    for (const [col, n] of [['rgba(130,214,96,.55)', 9], ['rgba(40,110,30,.45)', 7], ['rgba(170,236,120,.4)', 4]]) {
      c.strokeStyle = col; c.lineWidth = 0.9; c.beginPath();
      for (let u = 0; u < len; u += 0.25) for (let z = 0.1; z < WH - 0.1; z += 0.5) for (let k = 0; k < n / 4; k++) {
        const [bx, by] = F(u + rnd() * 0.25, z + rnd() * 0.5); c.moveTo(bx, by); c.lineTo(bx + (rnd() - 0.5) * 2.2, by - 2.5 - rnd() * 2.5);
      }
      c.stroke();
    }
    for (let u = 3; u < len; u += 3) poly(c, [F(u - 0.02, 0), F(u + 0.02, 0), F(u + 0.02, WH), F(u - 0.02, WH)], 'rgba(30,80,20,.35)', null);   // panel seams
    poly(c, [F(0, WH - 0.16), F(len, WH - 0.16), F(len, WH), F(0, WH)], '#f4f5f7', 'rgba(60,70,80,.25)');
    poly(c, [F(len - 0.14, 0), F(len, 0), F(len, WH), F(len - 0.14, WH)], '#f4f5f7', 'rgba(60,70,80,.25)');
    poly(c, [F(0, 0), F(len, 0), F(len, 0.12), F(0, 0.12)], '#e6e8ec', null);
    // the name, reading towards the back along the wall
    const name = String(w.brand || 'Deskside Office'), u0 = len - 2.2, zb = WH - 1.15;
    const [x0, y0] = F(u0, zb);
    c.save();
    c.translate(x0, y0); c.transform(1, -HY / HX, 0, 1, 0, 0);
    let size = 52;
    c.font = `600 ${size}px Mitr, "IBM Plex Sans Thai", sans-serif`;
    const room = (len - 6) * HX;
    if (c.measureText(name).width > room) { size = Math.max(22, Math.floor((size * room) / c.measureText(name).width)); c.font = `600 ${size}px Mitr, "IBM Plex Sans Thai", sans-serif`; }
    const tw = c.measureText(name).width;
    c.fillStyle = 'rgba(12,48,14,.45)'; c.fillText(name, 3, 3);
    c.shadowColor = 'rgba(255,255,255,.55)'; c.shadowBlur = 10;
    c.fillStyle = '#ffffff'; c.fillText(name, 0, 0);
    c.shadowBlur = 0;
    c.fillStyle = '#ffc845'; c.fillRect(0, 9, tw, 3);
    c.font = `500 ${Math.round(size * 0.24)}px Mitr, sans-serif`;
    if ('letterSpacing' in c) c.letterSpacing = `${Math.round(size * 0.12)}px`;
    c.fillStyle = '#fff7d6'; c.fillText('AI DEV HEADQUARTERS', 0, 9 + size * 0.42);
    c.restore();
  }

  const OAK = ['#dcc09a', '#d5b78e', '#e0c5a0', '#d1b188', '#d9bb93', '#cdac82'];
  const WALNUT = ['#8c5c3d', '#835535', '#936344', '#7c5032', '#88593a'];
  // three planks per tile running along x; joints staggered so every plank is two tiles long
  function drawPlanks(c, x, y, tones, tint) {
    for (let i = 0; i < 3; i++) {
      const row = y * 3 + i;
      const off = (hash(row * 7919) % 20) / 10;
      const y0 = y + i / 3, y1 = y + (i + 1) / 3;
      const joint = off + 2 * Math.ceil((x - off) / 2);
      const cuts = joint > x + 0.001 && joint < x + 0.999 ? [x, joint, x + 1] : [x, x + 1];
      for (let k = 0; k < cuts.length - 1; k++) {
        const seg = Math.floor(((cuts[k] + cuts[k + 1]) / 2 - off) / 2);
        let col = tones[hash(row * 131 + seg * 977) % tones.length];
        if (tint) col = mix(col, tint, 0.08);
        quad(c, [cuts[k], y0, 0], [cuts[k + 1], y0, 0], [cuts[k + 1], y1, 0], [cuts[k], y1, 0], col, null);
      }
      c.lineWidth = 0.7;
      c.strokeStyle = LOOK ? LOOK.plank : 'rgba(95,58,28,.30)';
      c.beginPath();
      const a = P(x, y1), b = P(x + 1, y1); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]);
      if (cuts.length === 3) { const p = P(joint, y0), q = P(joint, y1); c.moveTo(p[0], p[1]); c.lineTo(q[0], q[1]); }
      c.stroke();
      // grain
      c.strokeStyle = 'rgba(120,75,35,.09)';
      c.beginPath();
      const g0 = P(x, y0 + 0.16 + ((hash(row + x) % 5) - 2) * 0.02), g1 = P(x + 1, y0 + 0.17);
      c.moveTo(g0[0], g0[1]); c.lineTo(g1[0], g1[1]); c.stroke();
    }
  }
  const GRASS = ['#86b46c', '#7fae66', '#8cba72', '#79a862'];
  // artificial turf on the walkways: even green with mowing stripes and short bright blades
  function drawTurf(c, x, y) {
    const h = hash(x * 613 + y * 389);
    quad(c, [x, y, 0], [x + 1, y, 0], [x + 1, y + 1, 0], [x, y + 1, 0], (x >> 1) % 2 ? '#63b84d' : '#58ad44', null);
    c.strokeStyle = 'rgba(190,240,150,.28)'; c.lineWidth = 0.7; c.beginPath();
    for (let i = 0; i < 7; i++) {
      const u = ((h >> (i * 2)) % 10) / 10 + 0.04, v = ((h >> (i * 3 + 1)) % 9) / 9 + 0.05;
      const [bx, by] = P(x + u, y + v); c.moveTo(bx, by); c.lineTo(bx + (i % 2 ? 0.8 : -0.8), by - 2.4);
    }
    c.stroke();
    c.strokeStyle = 'rgba(40,90,30,.16)'; c.lineWidth = 0.7; c.beginPath();
    const a = P(x, y), b = P(x + 1, y); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]);
    c.stroke();
  }
  function drawGrass(c, x, y, tree, painted) {
    const h = hash(x * 977 + y * 131);
    if (!painted) {   // painted grass brings its own lawn; the petals and stepping stones still go on top
      quad(c, [x, y, 0], [x + 1, y, 0], [x + 1, y + 1, 0], [x, y + 1, 0], GRASS[h % GRASS.length], null);
      // a few blades
      c.strokeStyle = 'rgba(60,110,50,.35)'; c.lineWidth = 0.8; c.beginPath();
      for (let i = 0; i < 5; i++) {
        const u = ((h >> (i * 3)) % 9) / 9 + 0.05, v = ((h >> (i * 2 + 1)) % 8) / 8 + 0.06;
        const [bx, by] = P(x + u, y + v); c.moveTo(bx, by); c.lineTo(bx + (i % 2 ? 1.5 : -1.5), by - 3.5);
      }
      c.stroke();
      if (h % 7 === 0) { const [fx, fy] = P(x + 0.6, y + 0.4); c.fillStyle = ['#ffe27a', '#ffffff', '#ff9fb3'][h % 3]; c.beginPath(); c.arc(fx, fy - 1, 1.6, 0, Math.PI * 2); c.fill(); }
    }
    if (tree && Math.hypot(x + 0.5 - tree.x - 1, y + 0.5 - tree.y - 1) < 3.6) {
      for (let i = 0; i < 6; i++) {
        const u = ((h >> (i * 2 + 3)) % 10) / 10 + 0.05, v = ((h >> (i * 3)) % 10) / 10 + 0.05;
        const [px, py] = P(x + u, y + v);
        c.fillStyle = ['#ffc6d9', '#ffb0c8', '#ffe1ea'][(h >> i) % 3];
        c.beginPath(); c.ellipse(px, py, 1.9, 1.1, (i * 1.3) % 3, 0, Math.PI * 2); c.fill();
      }
    }
    // stepping stones round the tree
    if (tree) {
      const dx = Math.max(tree.x - x, 0, x - (tree.x + 1)), dy = Math.max(tree.y - y, 0, y - (tree.y + 1));
      if (Math.max(dx, dy) === 1) {
        const col = h % 2 ? '#d9d2c4' : '#cfc7b8';
        const [cx, cy] = P(x + 0.5, y + 0.5);
        c.fillStyle = 'rgba(40,50,30,.18)'; c.beginPath(); c.ellipse(cx, cy + 1.5, 19, 9, 0, 0, Math.PI * 2); c.fill();
        c.fillStyle = col; c.beginPath(); c.ellipse(cx, cy, 18, 8.5, (h % 5 - 2) * 0.05, 0, Math.PI * 2); c.fill();
        c.fillStyle = 'rgba(255,255,255,.25)'; c.beginPath(); c.ellipse(cx - 4, cy - 2, 7, 2.5, 0, 0, Math.PI * 2); c.fill();
      }
    }
  }
  // floors on several levels (tile.el): drawn lowest level first, each shifted up by its height, so a higher floor in
  // front covers the edge of a sunken one behind it; then the walls and risers between levels (drawLevelFaces)
  function drawFloor(c, w, day) {
    if (w.ring) return drawRingFloor(c, w, day);
    const levels = [...new Set(w.tiles.flat().map((t) => t.el || 0))].sort((a, b) => a - b);
    for (const lv of levels) {
      c.save();
      if (lv) c.translate(0, -lv * ZU);
      drawFloorLevel(c, w, lv);
      c.restore();
    }
    drawLevelFaces(c, w);
    drawFloorExtras(c, w, day);
  }
  // the vertical faces where the floor changes level: seen from the front, only a face whose back side is the higher one
  // shows (a sunken area's back walls, a raised one's front, every step's riser); a raised floor at the map's front edge
  // also shows its outer face down to the main floor
  function shadeFoot(c, a, b, d, f, drop) {
    const [x0, y0] = P(...a), [x1, y1] = P(...b), [x2, y2] = P(...d), [x3, y3] = P(...f);
    const g = c.createLinearGradient((x0 + x1) / 2, (y0 + y1) / 2, (x2 + x3) / 2, (y2 + y3) / 2);
    g.addColorStop(0, `rgba(20,14,8,${Math.min(0.42, 0.14 + drop * 0.16)})`); g.addColorStop(1, 'rgba(20,14,8,0)');
    c.fillStyle = g; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.lineTo(x2, y2); c.lineTo(x3, y3); c.closePath(); c.fill();
  }
  function terraceTrim(c, x, y, dx, dy, bottom, top) {
    const a = P(x, y, top), b = P(x + dx, y + dy, top), h = (top - bottom) * ZU;
    const riser = h < 0.7 * ZU;
    c.save();
    c.transform(b[0] - a[0], b[1] - a[1], 0, 1, a[0], a[1]);
    const g = c.createLinearGradient(0, 0, 0, h);
    if (riser) {
      g.addColorStop(0, '#9f5027'); g.addColorStop(0.38, '#ffc679'); g.addColorStop(1, '#f9dfca');
    } else {
      g.addColorStop(0, 'rgba(255,182,73,.52)'); g.addColorStop(0.36, 'rgba(255,130,50,.08)'); g.addColorStop(1, 'rgba(38,9,34,.55)');
    }
    c.fillStyle = g; c.fillRect(-0.005, 0, 1.01, h);
    c.fillStyle = Office.lightsOff ? '#e0aa70' : '#fff7bd';
    c.fillRect(0, 0, 1, riser ? 3.2 : 1.6);
    if (!Office.lightsOff && !riser && (x + y) % 3 === 0) {
      c.fillStyle = '#fff5af'; c.fillRect(0.36, h - 8, 0.28, 4);
    }
    c.restore();
  }
  function drawLevelFaces(c, w) {
    const A = !!w.atrium, F = LOOK && LOOK.face, BACK = F ? [F.back, F.back] : A ? ['#f4f3ef', '#eceae4'] : ['#e8dcc6', '#d9ccb4'], LEFT = F ? [F.left, F.left] : A ? ['#dedbd4', '#d3d0c8'] : ['#cdbfa6', '#bfb098'], EDGE_L = F ? F.line : 'rgba(70,55,40,.25)', LIP = F ? F.top : null;   // the atrium: white terrace edges
    const el = (x, y) => (w.tiles[y] && w.tiles[y][x] ? w.tiles[y][x].el || 0 : 0);
    for (let y = 0; y < w.H; y++) for (let x = 0; x < w.W; x++) {
      const e = el(x, y);
      const back = y > 0 ? el(x, y - 1) : e, left = x > 0 ? el(x - 1, y) : e;
      // contact shadow on the lower floor at the foot of a wall or riser, deeper for a taller drop: this is what makes the levels read
      if (back > e) shadeFoot(c, [x, y, e], [x + 1, y, e], [x + 1, y + 0.55, e], [x, y + 0.55, e], back - e);
      if (left > e) shadeFoot(c, [x, y, e], [x, y + 1, e], [x + 0.55, y + 1, e], [x + 0.55, y, e], left - e);
      if (back > e) {
        quad(c, [x, y, e], [x + 1, y, e], [x + 1, y, back], [x, y, back], back - e < 0.7 ? BACK[0] : BACK[1], EDGE_L, 0.8);
        if (F && back - e >= 0.7) { c.strokeStyle = F.slat; c.lineWidth = 0.9; c.beginPath(); for (let k = 0; k < 6; k++) { const a = P(x + k / 6, y, e + 0.04), b = P(x + k / 6, y, back - 0.06); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); } c.stroke(); }
        else if (back - e >= 0.7) for (let k = 1; k < 4; k++) { const z = e + ((back - e) * k) / 4, a = P(x, y, z), b = P(x + 1, y, z); c.strokeStyle = 'rgba(120,100,80,.18)'; c.lineWidth = 0.7; c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke(); }
        const a = P(x, y, back), b = P(x + 1, y, back); c.strokeStyle = LIP || 'rgba(255,255,255,.55)'; c.lineWidth = LIP ? 1.6 : 1; c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke();
      }
      if (left > e) {
        quad(c, [x, y, e], [x, y + 1, e], [x, y + 1, left], [x, y, left], left - e < 0.7 ? LEFT[0] : LEFT[1], EDGE_L, 0.8);
        if (F && left - e >= 0.7) { c.strokeStyle = F.slat; c.lineWidth = 0.9; c.beginPath(); for (let k = 0; k < 6; k++) { const p = P(x, y + k / 6, e + 0.04), q = P(x, y + k / 6, left - 0.06); c.moveTo(p[0], p[1]); c.lineTo(q[0], q[1]); } c.stroke(); }
        const a = P(x, y, left), b = P(x, y + 1, left); c.strokeStyle = LIP || 'rgba(255,255,255,.4)'; c.lineWidth = LIP ? 1.6 : 1; c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke();
      }
      if (foundry() && back > e) terraceTrim(c, x, y, 1, 0, e, back);
      if (foundry() && left > e) terraceTrim(c, x, y, 0, 1, e, left);
      if (e > 0 && y === w.H - 1) quad(c, [x, y + 1, 0], [x + 1, y + 1, 0], [x + 1, y + 1, e], [x, y + 1, e], BACK[0], EDGE_L, 0.8);
      if (e > 0 && x === w.W - 1) quad(c, [x + 1, y, 0], [x + 1, y + 1, 0], [x + 1, y + 1, e], [x + 1, y, e], LEFT[0], EDGE_L, 0.8);
    }
  }
  function drawFloorLevel(c, w, lv) {
    const groups = new Map(), tints = new Map(), lawn = [], fine = LOOK && lookDetail(c);
    const add = (m, k, v) => { if (!m.has(k)) m.set(k, []); m.get(k).push(v); };
    for (let y = 0; y < w.H; y++) for (let x = 0; x < w.W; x++) {
      const t = w.tiles[y][x];
      if ((t.el || 0) !== lv) continue;
      const z = t.zone;
      const key = LOOK ? null : floorArtKey(t);
      if (key) {
        add(groups, key, [x, y]);
        if (z && z.kind === 'dept' && (t.floor === 'carpet' || t.floor === 'wood')) add(tints, z.color, [x, y]);
        if (t.floor === 'grass') lawn.push([x, y]);
        continue;
      }
      if (t.floor === 'grass') { drawGrass(c, x, y, w.gardenTree); continue; }
      if (t.floor === 'turf') { drawTurf(c, x, y); continue; }
      if (t.floor === 'carpet' || t.floor === 'wood') {
        drawPlanks(c, x, y, z && (z.kind === 'boss' || z.kind === 'game' || z.kind === 'relax') ? (LOOK ? LOOK.walnut : WALNUT) : (LOOK ? LOOK.oak : OAK), z && z.kind === 'dept' ? z.color : null);
        continue;
      }
      if (t.floor === 'temple') {
        // polished white marble with gold inlay at every joint
        quad(c, [x, y, 0], [x + 1, y, 0], [x + 1, y + 1, 0], [x, y + 1, 0], (x + y) % 2 ? '#f7f3ea' : '#ede6d8', 'rgba(196,148,60,.45)', 0.9);
        if (hash(x * 977 + y) % 5 === 0) { c.strokeStyle = 'rgba(150,140,130,.18)'; c.lineWidth = 0.7; const a = P(x + 0.15, y + 0.2), b = P(x + 0.85, y + 0.75); c.beginPath(); c.moveTo(a[0], a[1]); c.quadraticCurveTo((a[0] + b[0]) / 2 - 4, (a[1] + b[1]) / 2 + 2, b[0], b[1]); c.stroke(); }
        continue;
      }
      if (t.floor === 'checker') {
        for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) quad(c, [x + i / 2, y + j / 2, 0], [x + i / 2 + 0.5, y + j / 2, 0], [x + i / 2 + 0.5, y + j / 2 + 0.5, 0], [x + i / 2, y + j / 2 + 0.5, 0], (i + j) % 2 ? '#34302f' : '#efe8dc', null);
        continue;
      }
      if (LOOK) { lookStone(c, x, y, fine); continue; }
      const h = hash(x * 131 + y);
      const base = t.floor === 'tile' ? ((x + y) % 2 ? '#f6f7f6' : '#e9eeed') : ((x >> 1) + (y >> 1)) % 2 ? '#ece6dc' : '#e6dfd3';
      quad(c, [x, y, 0], [x + 1, y, 0], [x + 1, y + 1, 0], [x, y + 1, 0], base, null);
      if (t.floor === 'tile') quad(c, [x, y, 0], [x + 1, y, 0], [x + 1, y + 1, 0], [x, y + 1, 0], null, 'rgba(110,140,140,.22)', 0.8);
      else {
        // large-format stone: grout only on every other line
        c.strokeStyle = 'rgba(140,125,105,.22)'; c.lineWidth = 0.8; c.beginPath();
        if (x % 2 === 0) { const a = P(x, y), b = P(x, y + 1); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); }
        if (y % 2 === 0) { const a = P(x, y), b = P(x + 1, y); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); }
        c.stroke();
        if (h % 11 === 0) { c.strokeStyle = 'rgba(160,145,130,.16)'; c.lineWidth = 0.7; const a = P(x + 0.2, y + 0.3), b = P(x + 0.8, y + 0.85); c.beginPath(); c.moveTo(a[0], a[1]); c.quadraticCurveTo((a[0] + b[0]) / 2 + 5, (a[1] + b[1]) / 2, b[0], b[1]); c.stroke(); }
      }
    }
    if (LOOK) flushLookStone(c);
    if (groups.size) fillFloorArt(c, groups, tints);
    for (const [x, y] of lawn) drawGrass(c, x, y, w.gardenTree, true);
  }
  function drawFloorExtras(c, w, day) {
    const atZone = (z, fn) => { c.save(); if (z.el) c.translate(0, -z.el * ZU); fn(); c.restore(); };
    if (LOOK) drawLookSun(c, w, day);
    // a coloured inlay along each department's edge, so rooms keep their colour on wood
    for (const z of w.zones) {
      if (z.kind === 'garden') continue;
      const col = z.kind === 'dept' ? z.color : shade(z.color, -0.1);
      atZone(z, () => quad(c, [z.x + 0.1, z.y + 0.1, 0], [z.x + z.w - 0.1, z.y + 0.1, 0], [z.x + z.w - 0.1, z.y + z.d - 0.1, 0], [z.x + 0.1, z.y + z.d - 0.1, 0], null, rgba(col, 0.55), 2));
    }
    // mood: the snooker room and the rest room are dimmer, with pools of lamp light
    for (const z of w.zones) {
      if (z.kind !== 'game' && z.kind !== 'relax') continue;
      c.save(); if (z.el) c.translate(0, -z.el * ZU);
      quad(c, [z.x, z.y, 0.001], [z.x + z.w, z.y, 0.001], [z.x + z.w, z.y + z.d, 0.001], [z.x, z.y + z.d, 0.001], z.kind === 'relax' ? 'rgba(34,20,58,.24)' : 'rgba(22,16,10,.2)', null);
      if (z.poolTable) floorEllipse(c, z.poolTable.x + 1.5, z.poolTable.y + 1, 2.3, 'rgba(255,240,200,.13)', 0.002, 0.8);
      for (const o of w.objects) {
        if (o.x < z.x || o.x >= z.x + z.w || o.y < z.y || o.y >= z.y + z.d) continue;
        if (o.type === 'lantern' || o.type === 'lamp' || o.type === 'lowtable') floorEllipse(c, o.x + 0.5, o.y + 0.5, 1.3, 'rgba(255,190,110,.12)', 0.002, 1);
        if (o.type === 'aquarium') floorEllipse(c, o.x + 1, o.y + 1, 1.8, 'rgba(90,190,255,.12)', 0.002, 1);
      }
      c.restore();
    }
    // a shaft of golden light falling on the temple floor before the throne
    for (const z of w.zones) if (z.throne) atZone(z, () => floorEllipse(c, z.throne.x, z.throne.y + 1.4, 2.8, `rgba(255,214,120,${0.2 - day.dark * 0.08})`, 0.002, 1));
    // skylight over the garden
    if (w.gardenTree) {
      const t = w.gardenTree, gz = w.zones.find((z) => z.kind === 'garden') || {};
      atZone(gz, () => floorEllipse(c, t.x + 1, t.y + 1, 2.6, `rgba(255,246,205,${0.16 * (1 - day.dark * 0.6)})`, 0.002, 1));
    }
    // polished sheen: light from the windows at the back fading toward the front
    const g = c.createLinearGradient(P(0, 0)[0], P(0, 0)[1], P(w.W, w.H)[0], P(w.W, w.H)[1]);
    g.addColorStop(0, 'rgba(255,255,255,.1)'); g.addColorStop(0.5, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(30,20,40,.05)');
    poly(c, [P(0, 0), P(w.W, 0), P(w.W, w.H), P(0, w.H)], g, null);
    // window light pooling on the floor from both glass walls
    if (day.dark < 0.85) {
      const a = 0.07 * (1 - day.dark);
      c.fillStyle = `rgba(255,247,222,${a})`;
      for (let x = 0; x < w.W; x += 1) poly(c, [P(x + 0.08, 0), P(x + 0.92, 0), P(x + 1.6, 2.8), P(x + 0.76, 2.8)], c.fillStyle, null);
      c.fillStyle = `rgba(255,247,222,${a * 0.7})`;
      for (let y = 0; y < w.H; y += 1) poly(c, [P(0, y + 0.08), P(0, y + 0.92), P(2.2, y + 1.5), P(2.2, y + 0.66)], c.fillStyle, null);
    }
  }

  // A running Greek key along x on the floor, between y0 and y0 + h.
  function meander(c, x0, x1, y0, h) {
    const L = (pts) => pts.forEach(([u, v], i) => { const [px, py] = P(u, y0 + v * h); if (i) c.lineTo(px, py); else c.moveTo(px, py); });
    c.strokeStyle = 'rgba(176,128,46,.6)'; c.lineWidth = 1; c.beginPath();
    for (let x = x0; x + h <= x1; x += h) L([[x, 1], [x, 0], [x + h * 0.8, 0], [x + h * 0.8, 0.72], [x + h * 0.32, 0.72], [x + h * 0.32, 0.36], [x + h * 0.56, 0.36]]);
    L([[x0, 1], [x1, 1]]);
    c.stroke();
  }

  function drawGlass(c, x, y, dir, w) {
    const a = [x, y];
    const b = dir === 'N' ? [x + 1, y] : [x, y + 1];
    const H = GLASS_H, RL = LOOK && LOOK.rail;
    const brass = foundry();
    quad(c, [...a, 0], [...b, 0], [...b, H], [...a, H], RL ? RL.glass : 'rgba(178,214,238,.2)', null);
    const r1 = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    poly(c, [P(...r1(0.18), 0.12), P(...r1(0.36), 0.12), P(...r1(0.7), H - 0.08), P(...r1(0.52), H - 0.08)], 'rgba(255,255,255,.2)', null);
    poly(c, [P(...r1(0.42), 0.12), P(...r1(0.47), 0.12), P(...r1(0.81), H - 0.08), P(...r1(0.76), H - 0.08)], 'rgba(255,255,255,.14)', null);
    // light satin-silver frames (the dark ones read as a game; anime offices are bright)
    quad(c, [...a, 0], [...b, 0], [...b, 0.07], [...a, 0.07], RL ? RL.foot : '#9aa3b2', null);
    const lip = brass ? 0.115 : 0.06;
    quad(c, [...a, H - lip], [...b, H - lip], [...b, H], [...a, H], RL ? RL.top : '#d5dbe4', RL ? RL.edge : 'rgba(70,80,100,.45)');
    const [h0x, h0y] = P(...a, H), [h1x, h1y] = P(...b, H);
    c.strokeStyle = RL ? RL.hi : 'rgba(255,255,255,.7)'; c.lineWidth = 0.8; c.beginPath(); c.moveTo(h0x, h0y); c.lineTo(h1x, h1y); c.stroke();
    const post = (p) => {
      const [px, py] = P(p[0], p[1], 0), [, ty] = P(p[0], p[1], H);
      if (brass) { c.fillStyle = '#68312b'; c.fillRect(px - 2.3, ty, 4.6, py - ty); }
      c.fillStyle = RL ? RL.post : '#b9c1ce'; c.fillRect(px - 1.3, ty, 2.6, py - ty);
      c.fillStyle = 'rgba(70,80,100,.4)'; c.fillRect(px - 1.3, ty, 0.6, py - ty);
      c.fillStyle = 'rgba(255,255,255,.65)'; c.fillRect(px + 0.5, ty, 0.7, py - ty);
    };
    if ((!RL || RL.ivy) && hash(`ivy${dir}${dir === 'N' ? `${x >> 2},${y}` : `${x},${y >> 2}`}`) % 3 === 0) {
      const rnd = seeded(`glass-ivy${x},${y},${dir}`);
      const F = (u, z) => P(...r1(u), z);
      vine(c, swagPts(F, 0, 1, H + 0.02, 0.06), rnd, { flowers: 0.06 });
      if (rnd() < 0.35) vine(c, strandPts(F, 0.2 + rnd() * 0.6, H, 0.3 + rnd() * 0.6, rnd), rnd);
    }
    post(a);
    const nextKey = dir === 'N' ? `${x + 1},${y},N` : `${x},${y + 1},W`;
    if (!w.edges.has(nextKey)) post(b);
  }

  /* ================= the village under the office: the company's front door, a street, your house across it ================= */
  // A second world with the same shape as the office one (tiles, edges, objects, lights ...), so the cache, the dirty
  // rects and the night layers draw it unchanged. The lift in the office corridor swaps between the two (Office.goScene).
  const VW = 28, VH = 19;
  const VHOME = { x: 9, y: 12, w: 8, d: 6, door: 12 };   // your house; its door (2 wide) is in the north wall, facing the street
  function buildVillage(officeName) {
    const W = VW, H = VH;
    const zones = [
      { id: '__lobby', name: 'หน้าบริษัท', kind: 'lobby', color: '#d9a441', x: 5, y: 3, w: 17, d: 2 },
      { id: '__home', name: 'บ้านของคุณ', kind: 'home', color: '#5aa8ff', x: VHOME.x, y: VHOME.y, w: VHOME.w, d: VHOME.d },
      { id: '__plaza', name: 'ลานน้ำพุ', kind: 'plaza', color: '#2ec4b6', x: 19, y: 11, w: 9, d: 8 },
    ];
    zones[0].door = { x: 12, w: 2, y: 5 };
    zones[1].door = { x: VHOME.door, w: 2, y: VHOME.y };
    zones[2].door = { x: 22, w: 2, y: 11 };
    const tiles = [];
    for (let y = 0; y < H; y++) { tiles.push([]); for (let x = 0; x < W; x++) tiles[y].push({ zone: null, floor: 'grass' }); }
    const fill = (x0, y0, w, d, floor) => { for (let y = y0; y < y0 + d; y++) for (let x = x0; x < x0 + w; x++) if (tiles[y] && tiles[y][x]) tiles[y][x].floor = floor; };
    fill(5, 0, 17, 5, 'court');                               // marble forecourt (the building stands on the back of it)
    fill(0, 5, W, 2, 'walk'); fill(0, 10, W, 1, 'walk');      // pavements either side
    fill(0, 7, W, 3, 'road'); fill(12, 7, 3, 3, 'cross');     // the street, and a crossing from the company to your door
    fill(VHOME.x, 11, VHOME.w, 1, 'yard'); fill(12, 11, 2, 1, 'path');
    fill(VHOME.x, VHOME.y, VHOME.w, VHOME.d, 'wood');
    fill(19, 11, 9, 8, 'plaza');
    for (const z of zones) for (let y = z.y; y < z.y + z.d; y++) for (let x = z.x; x < z.x + z.w; x++) tiles[y][x].zone = z;

    // the house: tall walls at the back (north, west) drawn with the ground, low walls at the front so you see in
    const edges = new Map(), edgeStyle = new Map();
    const wall = (k, style) => { edges.set(k, true); edgeStyle.set(k, style); };
    for (let x = VHOME.x; x < VHOME.x + VHOME.w; x++) {
      if (x !== VHOME.door && x !== VHOME.door + 1) wall(`${x},${VHOME.y},N`, 'back');
      wall(`${x},${VHOME.y + VHOME.d},N`, 'low');
    }
    for (let y = VHOME.y; y < VHOME.y + VHOME.d; y++) { wall(`${VHOME.x},${y},W`, 'back'); wall(`${VHOME.x + VHOME.w},${y},W`, 'low'); }

    const objects = [], lights = [], playerSeats = [];
    const add = (o) => { o.ax = o.x + (o.w || 1) - 1; o.ay = o.y + (o.d || 1) - 1; objects.push(o); return o; };
    // the tall back walls, a piece per segment sorted like the office glass, so whoever walks behind them is hidden
    for (let x = VHOME.x; x < VHOME.x + VHOME.w; x++) add({ type: 'homewall', seg: 'N', x, y: VHOME.y, w: 1, d: 1, keySub: 0.05 });
    for (let y = VHOME.y; y < VHOME.y + VHOME.d; y++) add({ type: 'homewall', seg: 'W', x: VHOME.x, y, w: 1, d: 1, keySub: 1.05 });
    add({ type: 'vcompany', x: 5, y: 0, w: 17, d: 3, block: true, name: officeName });
    const lift = add({ type: 'vportico', x: 10, y: 3, w: 6, d: 1, block: true, name: officeName });
    lights.push({ x: 11.2, y: 3.9, z: 2.2, r: 2.4, kind: 'warm' }, { x: 14.8, y: 3.9, z: 2.2, r: 2.4, kind: 'warm' });
    for (const [x, y] of [[0, 0], [2, 0], [1, 2], [3, 1], [0, 4], [3, 3], [4, 0], [1, 4]]) add({ type: 'cypress', x, y, w: 1, d: 1, block: true, v: (x * 3 + y) % 3 });
    for (const [x, y, v] of [[22, 0, 0], [22, 2, 1], [27, 3, 0]]) add({ type: 'olive', x, y, w: 1, d: 1, block: true, v });
    // Hermes' shop: plugins and skills for the team (E opens it)
    const shopStall = add({ type: 'vshop', x: 23, y: 0, w: 4, d: 3, block: true, reach: 3.8 });
    lights.push({ x: 23.4, y: 2.9, z: 1.9, r: 2.2, kind: 'warm' }, { x: 26.6, y: 2.9, z: 1.9, r: 2.2, kind: 'warm' });
    for (const [x, y] of [[5, 4], [21, 4], [9, 4], [17, 4]]) add({ type: 'vpot', x, y, w: 1, d: 1, block: true, v: x % 3 });
    // street lamps along both pavements
    for (const x of [2, 8, 18, 24]) { add({ type: 'vlamp', x, y: 6, w: 1, d: 1, block: true }); lights.push({ x: x + 0.5, y: 6.5, z: 2.3, r: 3.4, kind: 'warm' }); }
    for (const x of [6, 19, 26]) { add({ type: 'vlamp', x, y: 10, w: 1, d: 1, block: true }); lights.push({ x: x + 0.5, y: 10.5, z: 2.3, r: 3.4, kind: 'warm' }); }
    // your front yard: flowers, a mailbox whose flag goes up when work waits for you
    add({ type: 'bougain', x: VHOME.x, y: 11, w: 1, d: 1, block: true });
    add({ type: 'bougain', x: VHOME.x + VHOME.w - 1, y: 11, w: 1, d: 1, block: true });
    add({ type: 'vpot', x: 11, y: 11, w: 1, d: 1, block: true, v: 1 });
    const mail = add({ type: 'vmail', x: 14, y: 11, w: 1, d: 1, block: true });
    add({ type: 'vpot', x: 15, y: 11, w: 1, d: 1, block: true, v: 2 });
    add({ type: 'vpot', x: 10, y: 11, w: 1, d: 1, block: true, v: 0 });
    // planting all along the outside of the house: the back walls are drawn with the ground, so nobody may stand
    // behind them (they would look as if standing on the wall); the yard row keeps only the path to the door
    for (let y = 11; y <= VHOME.y + VHOME.d; y++) add({ type: ['vpot', 'bougain', 'cypress'][y % 3], x: VHOME.x - 1, y, w: 1, d: 1, block: true, v: y % 3 });
    for (let x = VHOME.x; x < VHOME.x + VHOME.w; x++) add({ type: x % 2 ? 'bougain' : 'vpot', x, y: VHOME.y + VHOME.d, w: 1, d: 1, block: true, v: x % 3 });
    // inside: living room by the door, kitchen along the street wall, dining corner, bedroom at the back
    add({ type: 'rug', x: VHOME.x, y: 12, w: 4, d: 3, flat: true, tone: 'home' });
    const tv = add({ type: 'hometv', x: 10, y: 12, w: 2, d: 1, block: true });
    add({ type: 'lamp', x: 9, y: 12, w: 1, d: 1, block: true });
    add({ type: 'lowtable', x: 10, y: 13, w: 1, d: 1, block: true });
    add({ type: 'vplant', x: 11, y: 13, w: 1, d: 1, block: true });
    add({ type: 'sofa', x: 10, y: 14, w: 2, d: 1, block: true });
    playerSeats.push({ x: 10.5, y: 14.45, dir: 'N', out: [10, 15] }, { x: 11.5, y: 14.45, dir: 'N', out: [11, 15] });
    add({ type: 'vkitchen', x: 14, y: 12, w: 3, d: 1, block: true });
    add({ type: 'bistro', x: 15, y: 14, w: 1, d: 1, block: true });
    for (const [sx, dir] of [[14.5, 'E'], [16.5, 'W']]) { add({ type: 'cafestool', x: Math.floor(sx), y: 14, w: 1, d: 1, cx: sx, cy: 14.5 }); playerSeats.push({ x: sx, y: 14.5, dir }); }
    add({ type: 'vbed', x: 9, y: 16, w: 2, d: 2, block: true });
    playerSeats.push({ x: 10.15, y: 17, dir: 'E', out: [11, 16], lie: { x: 9, y: 16 }, reach: 2 });
    add({ type: 'vnight', x: 9, y: 15, w: 1, d: 1, block: true });
    add({ type: 'cabinet', x: 12, y: 17, w: 1, d: 1, block: true });
    add({ type: 'plant', x: 16, y: 17, w: 1, d: 1, block: true, v: 1 });
    lights.push({ x: 12.5, y: 14.5, z: 1.8, r: 4.2, kind: 'warm' }, { x: 9.8, y: 16.6, z: 1, r: 1.6, kind: 'warm' }, { x: 11, y: 12.7, z: 1, r: 1.8, kind: 'tv' });
    // the plaza: a fountain, olive trees, benches facing the water, a café table under a parasol
    add({ type: 'vfountain', x: 22, y: 13, w: 2, d: 2, block: true });
    lights.push({ x: 23, y: 14, z: 0.8, r: 2.6, kind: 'aqua' });
    for (const [x, y, v] of [[19, 12, 0], [27, 12, 1], [27, 18, 0], [19, 18, 1]]) add({ type: 'olive', x, y, w: 1, d: 1, block: true, v });
    add({ type: 'bench', x: 22, y: 16, w: 2, d: 1, block: true, face: 'N' });
    playerSeats.push({ x: 22.5, y: 16.45, dir: 'N' }, { x: 23.5, y: 16.45, dir: 'N' });
    add({ type: 'vparasol', x: 25, y: 15, w: 1, d: 1, block: true });
    for (const [sx, dir] of [[24.5, 'E'], [26.5, 'W']]) { add({ type: 'cafestool', x: Math.floor(sx), y: 15, w: 1, d: 1, cx: sx, cy: 15.5 }); playerSeats.push({ x: sx, y: 15.5, dir }); }
    for (const [x, y] of [[20, 14], [26, 13], [21, 17], [25, 17]]) add({ type: 'vpot', x, y, w: 1, d: 1, block: true, v: (x + y) % 3 });
    // whitewashed neighbours with blue doors and a dome
    add({ type: 'vhouse', x: 0, y: 12, w: 3, d: 3, block: true, v: 0 });
    add({ type: 'vhouse', x: 4, y: 13, w: 3, d: 2, block: true, v: 1 });
    add({ type: 'vhouse', x: 0, y: 16, w: 3, d: 3, block: true, v: 2 });
    add({ type: 'bougain', x: 3, y: 12, w: 1, d: 1, block: true });
    add({ type: 'bougain', x: 7, y: 15, w: 1, d: 1, block: true });
    add({ type: 'cypress', x: 4, y: 17, w: 1, d: 1, block: true, v: 1 });
    add({ type: 'cypress', x: 7, y: 12, w: 1, d: 1, block: true, v: 2 });
    for (const [x, y] of [[4, 11], [6, 16]]) lights.push({ x: x + 0.5, y: y + 0.5, z: 1.4, r: 2, kind: 'warm' });

    const world = { kind: 'village', W, H, zones, tiles, edges, edgeStyle, objects, lights, seats: {}, spots: [], meetingSeats: [], d0: 0, CORR: 0, corridors: [], top: 6.2, home: VHOME };
    world.rebuildBlock = () => {
      world.block = tiles.map((row) => row.map(() => false));
      for (const o of objects) if (o.block) for (let i = 0; i < o.w; i++) for (let j = 0; j < o.d; j++) if (world.block[o.y + j]) world.block[o.y + j][o.x + i] = true;
    };
    world.rebuildBlock();
    world.finish = () => {
      world.byTile = new Map();
      for (const o of objects) {
        const k = `${o.ax},${o.ay}`;
        if (!world.byTile.has(k)) world.byTile.set(k, []);
        world.byTile.get(k).push(o);
      }
      world.walk = [];
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (!world.block[y][x]) world.walk.push({ x, y, zone: tiles[y][x].zone });
    };
    world.finish();
    Object.assign(world, { lift, shop: shopStall, homeTv: tv, mail, drinks: [], trashes: [], surfaces: [], playerSeats, start: { x: 12.5, y: 4.6 } });
    return world;
  }

  // the floating island under the village: rock strata tapering into the clouds, a waterfall off the plaza
  function drawIsland(c, w, day) {
    const tint = tintFor(day);
    const faces = [
      { m: [HX, HY, 0, -ZU, -w.H * HX, w.H * HY], len: w.W, tone: 0, seed: 7 },     // south face (y = H)
      { m: [-HX, HY, 0, -ZU, w.W * HX, w.W * HY], len: w.H, tone: -0.2, seed: 13 },  // east face (x = W)
    ];
    for (const f of faces) {
      const rnd = seeded(f.seed * 7919);
      const depth = (u) => 1.1 + 4.2 * Math.pow(Math.sin(Math.PI * clamp(u / f.len, 0, 1)), 0.7) * (0.85 + rnd() * 0.3);
      c.save();
      c.transform(...f.m);
      const outline = [];
      for (let u = 0; u <= f.len + 1e-6; u += 0.5) outline.push([u, -depth(u)]);
      const shape = () => { c.beginPath(); c.moveTo(0, 0); c.lineTo(f.len, 0); for (let i = outline.length - 1; i >= 0; i--) c.lineTo(outline[i][0], outline[i][1]); c.closePath(); };
      const g = c.createLinearGradient(0, 0, 0, -5.6);
      g.addColorStop(0, shade(tint('#d8c6a6', 0.8), f.tone)); g.addColorStop(0.35, shade(tint('#b59d7d', 0.8), f.tone)); g.addColorStop(1, shade(tint('#6f5d4c', 0.8), f.tone));
      shape(); c.fillStyle = g; c.fill();
      c.save(); shape(); c.clip();
      // strata and boulders
      for (let k = 0; k < 7; k++) {
        const z = -0.55 - k * 0.62;
        c.strokeStyle = `rgba(60,40,25,${0.16 + (k % 2) * 0.06})`; c.lineWidth = 0.035;
        c.beginPath();
        for (let u = 0; u <= f.len; u += 0.5) { const zz = z + Math.sin(u * 0.9 + k * 1.7) * 0.09; if (u) c.lineTo(u, zz); else c.moveTo(u, zz); }
        c.stroke();
      }
      for (let i = 0; i < f.len * 1.6; i++) {
        const u = rnd() * f.len, z = -0.6 - rnd() * 3.6, r = 0.12 + rnd() * 0.22;
        c.fillStyle = `rgba(255,240,215,${0.07 + rnd() * 0.06})`; c.beginPath(); c.ellipse(u, z, r * 1.6, r, 0, 0, Math.PI * 2); c.fill();
        c.fillStyle = 'rgba(50,30,20,.12)'; c.beginPath(); c.ellipse(u + 0.05, z - r * 0.5, r * 1.5, r * 0.4, 0, 0, Math.PI * 2); c.fill();
      }
      c.restore();
      // the turf lip and grass tufts hanging over the edge
      c.fillStyle = tint('#7aa65e', 0.8); c.fillRect(0, -0.16, f.len, 0.16);
      c.fillStyle = tint('#5f8c48', 0.8); c.fillRect(0, -0.2, f.len, 0.05);
      for (let u = 0.1; u < f.len; u += 0.18 + rnd() * 0.2) {
        const h = 0.12 + rnd() * 0.35;
        c.fillStyle = tint(rnd() < 0.5 ? '#6f9c53' : '#5b8743', 0.8);
        c.beginPath(); c.moveTo(u - 0.06, -0.15); c.lineTo(u + 0.06, -0.15); c.lineTo(u + 0.01, -0.15 - h); c.closePath(); c.fill();
      }
      // roots and ivy trailing down
      c.strokeStyle = tint('#4d6a32', 0.8); c.lineWidth = 0.03;
      for (let u = 0.6; u < f.len; u += 1.3 + rnd()) {
        const len = 0.6 + rnd() * 1.8;
        c.beginPath(); c.moveTo(u, -0.18);
        c.bezierCurveTo(u + 0.2, -0.18 - len * 0.4, u - 0.2, -0.18 - len * 0.7, u + 0.05, -0.18 - len); c.stroke();
        c.fillStyle = tint('#6f9c53', 0.8);
        for (let k = 1; k < 5; k++) { c.beginPath(); c.ellipse(u + Math.sin(k * 2.1) * 0.08, -0.18 - (len * k) / 5, 0.07, 0.04, 0.6, 0, Math.PI * 2); c.fill(); }
      }
      // the plaza fountain's overflow pours off the east side
      if (f.seed === 13) {
        const u0 = 14.6, wf = 0.55, bot = -depth(u0) - 0.6;
        const gw = c.createLinearGradient(0, 0, 0, bot);
        gw.addColorStop(0, 'rgba(210,240,255,.95)'); gw.addColorStop(0.7, 'rgba(170,220,250,.75)'); gw.addColorStop(1, 'rgba(220,240,255,0)');
        c.fillStyle = gw; c.fillRect(u0, bot, wf, -bot);
        c.strokeStyle = 'rgba(255,255,255,.7)'; c.lineWidth = 0.025;
        for (let k = 0; k < 5; k++) { const u = u0 + 0.08 + k * 0.1; c.beginPath(); c.moveTo(u, -0.05); c.lineTo(u + Math.sin(k) * 0.03, bot * 0.8); c.stroke(); }
        c.fillStyle = 'rgba(255,255,255,.35)'; c.beginPath(); c.ellipse(u0 + wf / 2, bot + 0.3, 0.9, 0.35, 0, 0, Math.PI * 2); c.fill();
      }
      c.restore();
    }
  }

  const STONE = ['#a49d95', '#958e86', '#aca59c', '#8d8780', '#9d968e'];
  function drawVillageGround(c, w, day) {
    const tint = tintFor(day);
    for (let y = 0; y < w.H; y++) for (let x = 0; x < w.W; x++) {
      const fl = w.tiles[y][x].floor, h = hash(x * 977 + y * 131);
      if (fl === 'grass') { drawGrass(c, x, y, null); continue; }
      if (fl === 'wood') { drawPlanks(c, x, y, OAK, null); continue; }
      if (fl === 'walk' || fl === 'yard') {
        // pale limestone slabs, four to a tile
        for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
          const col = fl === 'yard' ? ['#e9d6bd', '#e3cdb0', '#eddcc6'][(h >>> (i * 2 + j)) % 3] : ['#ece4d4', '#e5dccb', '#efe8da'][(h >>> (i * 2 + j)) % 3];
          quad(c, [x + i / 2, y + j / 2, 0], [x + i / 2 + 0.5, y + j / 2, 0], [x + i / 2 + 0.5, y + j / 2 + 0.5, 0], [x + i / 2, y + j / 2 + 0.5, 0], tint(col, 0.75), 'rgba(140,120,90,.28)', 0.6);
        }
        continue;
      }
      if (fl === 'court' || fl === 'plaza') {
        quad(c, [x, y, 0], [x + 1, y, 0], [x + 1, y + 1, 0], [x, y + 1, 0], tint((x + y) % 2 ? '#f6f2e9' : '#ebe4d6', 0.75), fl === 'court' ? 'rgba(196,148,60,.4)' : 'rgba(90,140,190,.32)', 0.8);
        continue;
      }
      if (fl === 'path') {
        quad(c, [x, y, 0], [x + 1, y, 0], [x + 1, y + 1, 0], [x, y + 1, 0], tint('#d8b48e', 0.75), 'rgba(150,100,60,.35)', 0.7);
        continue;
      }
      // road and crossing: grey cobbles set in white mortar, the island way
      quad(c, [x, y, 0], [x + 1, y, 0], [x + 1, y + 1, 0], [x, y + 1, 0], tint('#efe9df', 0.75), null);
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
        const k = (h >>> ((i * 3 + j) % 13)) % STONE.length, e = 0.035;
        const ox = ((h >>> (i + j * 2)) % 3) * 0.012;
        quad(c, [x + i / 3 + e + ox, y + j / 3 + e, 0], [x + (i + 1) / 3 - e, y + j / 3 + e, 0], [x + (i + 1) / 3 - e, y + (j + 1) / 3 - e, 0], [x + i / 3 + e, y + (j + 1) / 3 - e, 0], tint(STONE[k], 0.75), null);
      }
      if (fl === 'cross') {
        // zebra bars, long along the street, stepped across from pavement to pavement
        for (let s = 0; s < 3; s++) {
          const y0 = y + s / 3 + 0.06, y1 = y0 + 0.2;
          quad(c, [x + 0.04, y0, 0.002], [x + 0.96, y0, 0.002], [x + 0.96, y1, 0.002], [x + 0.04, y1, 0.002], 'rgba(255,255,255,.88)', null);
        }
      } else if (y === 8) {
        // a gold centre line in dashes
        quad(c, [x + 0.15, y + 0.46, 0.002], [x + 0.65, y + 0.46, 0.002], [x + 0.65, y + 0.54, 0.002], [x + 0.15, y + 0.54, 0.002], 'rgba(217,164,65,.85)', null);
      }
    }
    // kerbs along the pavements
    const curb = tint('#d6cdbd', 0.75);
    for (let x = 0; x < w.W; x++) {
      quad(c, [x, 7, 0], [x + 1, 7, 0], [x + 1, 7, 0.07], [x, 7, 0.07], shade(curb, -0.18), null);
      quad(c, [x, 6.9, 0.07], [x + 1, 6.9, 0.07], [x + 1, 7, 0.07], [x, 7, 0.07], curb, null);
      quad(c, [x, 10, 0.07], [x + 1, 10, 0.07], [x + 1, 10.1, 0.07], [x, 10.1, 0.07], curb, null);
    }
    // a low white balustrade along the back edges of the island
    const bal = tint('#f1ece2', 0.75);
    for (let x = 0; x < w.W; x++) if (x < 5 || x > 21) { quad(c, [x, 0, 0], [x + 1, 0, 0], [x + 1, 0, 0.5], [x, 0, 0.5], shade(bal, -0.06), null); quad(c, [x, -0.12, 0.5], [x + 1, -0.12, 0.5], [x + 1, 0, 0.5], [x, 0, 0.5], bal, null); }
    for (let y = 0; y < w.H; y++) { quad(c, [0, y, 0], [0, y + 1, 0], [0, y + 1, 0.5], [0, y, 0.5], shade(bal, -0.16), null); quad(c, [-0.12, y, 0.5], [-0.12, y + 1, 0.5], [0, y + 1, 0.5], [0, y, 0.5], bal, null); }
  }
  // one piece of the back walls: the whole wall drawing, clipped to this segment
  function drawHomeWallSeg(c, o, off) {
    const H = 3.0, e = 0.25, first = o.seg === 'N' ? o.x === off.world.home.x : o.y === off.world.home.y;
    const pts = o.seg === 'N'
      ? [P(o.x - (first ? e : 0), o.y, 0), P(o.x + 1, o.y, 0), P(o.x + 1, o.y, H), P(o.x + 1, o.y - e, H), P(o.x - (first ? e : 0), o.y - e, H), P(o.x - (first ? e : 0), o.y, H)]
      : [P(o.x, o.y - (first ? e : 0), 0), P(o.x, o.y + 1, 0), P(o.x, o.y + 1, H), P(o.x - e, o.y + 1, H), P(o.x - e, o.y - (first ? e : 0), H), P(o.x, o.y - (first ? e : 0), H)];
    if (o.seg === 'N' && o.x === off.world.home.door + 1) pts.push(P(o.x + 1.15, o.y + 0.95, 0), P(o.x + 1.15, o.y + 0.95, 2.1));   // the door stands open into the room
    const shape = hull(pts);
    c.save();
    c.beginPath(); shape.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); c.clip();
    drawHomeWalls(c, off.world, off.day);
    c.restore();
  }

  // the back walls of your house, seen from inside: plaster, blue trim, windows, a painting, bougainvillea over the top
  function drawHomeWalls(c, w, day) {
    const tint = tintFor(day), Hh = 2.3, hm = w.home;
    const plaster = tint('#f8f3ea', 0.7), plasterDk = tint('#ebe3d6', 0.7), blue = tint('#2f6fb3', 0.6);
    const night = day.dark > 0.3;
    // north wall (y = hm.y): faces south into the room
    for (let x = hm.x; x < hm.x + hm.w; x++) {
      const door = x === hm.door || x === hm.door + 1;
      if (door) {
        quad(c, [x, hm.y, 1.95], [x + 1, hm.y, 1.95], [x + 1, hm.y, Hh], [x, hm.y, Hh], plaster, null);
        continue;
      }
      quad(c, [x, hm.y, 0], [x + 1, hm.y, 0], [x + 1, hm.y, Hh], [x, hm.y, Hh], x % 2 ? plaster : shade(plaster, -0.015), null);
      quad(c, [x, hm.y, 0], [x + 1, hm.y, 0], [x + 1, hm.y, 0.12], [x, hm.y, 0.12], tint('#d9cfbf', 0.7), null);   // skirting
    }
    // door frame (blue) with the door open against the wall
    const dx = hm.door;
    quad(c, [dx - 0.08, hm.y, 0], [dx, hm.y, 0], [dx, hm.y, 2.0], [dx - 0.08, hm.y, 2.0], blue, null);
    quad(c, [dx + 2, hm.y, 0], [dx + 2.08, hm.y, 0], [dx + 2.08, hm.y, 2.0], [dx + 2, hm.y, 2.0], blue, null);
    quad(c, [dx - 0.08, hm.y, 1.95], [dx + 2.08, hm.y, 1.95], [dx + 2.08, hm.y, 2.05], [dx - 0.08, hm.y, 2.05], blue, null);
    quad(c, [dx + 2.08, hm.y, 0.02], [dx + 2.08, hm.y + 0.85, 0.02], [dx + 2.08, hm.y + 0.85, 1.9], [dx + 2.08, hm.y, 1.9], shade(blue, -0.1), 'rgba(20,40,80,.4)', 0.6);
    for (const v of [0.35, 1.1]) { const F = (u, vv) => P(dx + 2.09, hm.y + 0.1 + u * 0.65, v + vv * 0.6); faceRect(c, F, 0, 0, 1, 1, null, 'rgba(255,255,255,.25)'); }
    // window over the kitchen counter, a painting of the mountain over the TV
    const F = southFace(hm.x + 5.2, hm.y, 1.15, 1.6, 0.85);
    faceRect(c, F, -0.06, -0.08, 1.12, 1.16, blue);
    faceRect(c, F, 0, 0, 1, 1, night ? 'rgba(40,50,110,.95)' : tint('#bfe3ff', 0.4));
    if (!night) faceRect(c, F, 0.05, 0.05, 0.45, 0.3, 'rgba(255,255,255,.55)');
    faceRect(c, F, 0.485, 0, 0.03, 1, blue); faceRect(c, F, 0, 0.48, 1, 0.04, blue);
    const Pn = southFace(hm.x + 1.15, hm.y, 1.45, 1.7, 0.6);
    faceRect(c, Pn, -0.04, -0.06, 1.08, 1.12, tint('#b8862e', 0.6));
    faceRect(c, Pn, 0, 0, 1, 1, tint('#9fc5e8', 0.6));
    poly(c, [Pn(0, 0.05), Pn(0.3, 0.6), Pn(0.5, 0.35), Pn(0.75, 0.75), Pn(1, 0.25), Pn(1, 0), Pn(0, 0)], tint('#7d86a8', 0.6), null);
    poly(c, [Pn(0.24, 0.5), Pn(0.3, 0.6), Pn(0.36, 0.5)], '#ffffff', null);
    // west wall (x = hm.x): faces east into the room
    for (let y = hm.y; y < hm.y + hm.d; y++) {
      quad(c, [hm.x, y, 0], [hm.x, y + 1, 0], [hm.x, y + 1, Hh], [hm.x, y, Hh], y % 2 ? plasterDk : shade(plasterDk, -0.015), null);
      quad(c, [hm.x, y, 0], [hm.x, y + 1, 0], [hm.x, y + 1, 0.12], [hm.x, y, 0.12], tint('#cfc4b2', 0.7), null);
    }
    for (const wy of [hm.y + 3.15, hm.y + 0.15]) {
      if (wy < hm.y + 1) continue;
      const E = eastFace(hm.x + 0.001, wy, 1.05, 1.1, 0.9);
      faceRect(c, E, -0.08, -0.08, 1.16, 1.16, blue);
      faceRect(c, E, 0, 0, 1, 1, night ? 'rgba(40,50,110,.95)' : tint('#bfe3ff', 0.4));
      faceRect(c, E, 0.485, 0, 0.03, 1, blue);
      for (const s of [-0.38, 1.04]) faceRect(c, E, s, -0.02, 0.34, 1.04, shade(blue, 0.08), 'rgba(20,40,80,.35)');   // open shutters
    }
    // wall tops: a white cap with a blue band, bougainvillea spilling over
    const cap = tint('#ffffff', 0.6);
    quad(c, [hm.x - 0.14, hm.y - 0.14, Hh], [hm.x + hm.w, hm.y - 0.14, Hh], [hm.x + hm.w, hm.y, Hh], [hm.x, hm.y, Hh], cap, null);
    quad(c, [hm.x - 0.14, hm.y - 0.14, Hh], [hm.x, hm.y, Hh], [hm.x, hm.y + hm.d, Hh], [hm.x - 0.14, hm.y + hm.d, Hh], cap, null);
    quad(c, [hm.x, hm.y, Hh - 0.1], [hm.x + hm.w, hm.y, Hh - 0.1], [hm.x + hm.w, hm.y, Hh - 0.04], [hm.x, hm.y, Hh - 0.04], blue, null);
    quad(c, [hm.x, hm.y, Hh - 0.1], [hm.x, hm.y + hm.d, Hh - 0.1], [hm.x, hm.y + hm.d, Hh - 0.04], [hm.x, hm.y, Hh - 0.04], blue, null);
    const rnd = seeded(4242);
    const flowers = (pts) => {
      for (const [px, py] of pts) for (let k = 0; k < 9; k++) {
        c.fillStyle = k % 3 ? tint('#e8559c', 0.6) : tint('#5b8a3e', 0.6);
        c.beginPath(); c.arc(px + (rnd() - 0.5) * 14, py + rnd() * 16 - 2, 1.4 + rnd() * 1.6, 0, Math.PI * 2); c.fill();
      }
    };
    flowers([P(hm.x + 0.3, hm.y, Hh), P(hm.x + 0.9, hm.y, Hh - 0.1), P(hm.x + 6.8, hm.y, Hh), P(hm.x + 7.6, hm.y, Hh - 0.15), P(hm.x, hm.y + 4.5, Hh), P(hm.x, hm.y + 5.3, Hh - 0.1)]);
  }
  // the low front walls of the house (statics): white with a blue cap
  function drawLowWall(c, x, y, dir) {
    const col = { base: '#f4efe7', top: '#2f6fb3', south: '#ece5da', east: '#ded5c7' };
    if (dir === 'N') box(c, x, y - 0.08, 0, 1, 0.16, 0.55, col);
    else box(c, x - 0.08, y, 0, 0.16, 1, 0.55, col);
  }

  function drawCypress(c, o, dark) {
    const x = o.x + 0.5, y = o.y + 0.5, h = 2.5 + (o.v || 0) * 0.35;
    floorEllipse(c, x + 0.08, y + 0.08, 0.32, 'rgba(30,40,20,.2)', 0.003, 0.9);
    cyl(c, x, y, 0, 0.06, 0.3, '#6b4a2f', '#7d583a', null);
    const [bx, by] = P(x, y, 0.2), [, ty] = P(x, y, h);
    const wdt = 11 + (o.v || 0) * 1.5;
    const g = c.createLinearGradient(bx - wdt, 0, bx + wdt, 0);
    g.addColorStop(0, dark > 0.3 ? '#2a4a3a' : '#4f7d4f'); g.addColorStop(0.55, dark > 0.3 ? '#1d3a2c' : '#2f5c38'); g.addColorStop(1, dark > 0.3 ? '#132a20' : '#21452b');
    c.fillStyle = g;
    c.beginPath(); c.moveTo(bx, ty); c.bezierCurveTo(bx + wdt * 1.1, ty + (by - ty) * 0.35, bx + wdt, by - 2, bx, by + 1); c.bezierCurveTo(bx - wdt, by - 2, bx - wdt * 1.1, ty + (by - ty) * 0.35, bx, ty); c.fill();
    c.strokeStyle = 'rgba(255,255,255,.12)'; c.lineWidth = 1;
    for (let k = 1; k < 6; k++) { const yy = ty + (by - ty) * (k / 6.5); c.beginPath(); c.moveTo(bx - wdt * 0.5, yy + 3); c.quadraticCurveTo(bx - wdt * 0.1, yy - 1, bx + wdt * 0.2, yy + 2); c.stroke(); }
  }
  function drawOlive(c, o, dark) {
    const x = o.x + 0.5, y = o.y + 0.5;
    floorEllipse(c, x + 0.1, y + 0.1, 0.5, 'rgba(30,40,20,.18)', 0.003, 0.9);
    const [bx, by] = P(x, y, 0), [tx, ty] = P(x, y, 1.15);
    c.strokeStyle = '#6e5844'; c.lineWidth = 4; c.lineCap = 'round';
    c.beginPath(); c.moveTo(bx, by); c.bezierCurveTo(bx - 4, by - 10, tx + 5, ty + 12, tx, ty); c.stroke();
    c.lineWidth = 2; c.beginPath(); c.moveTo(tx, ty + 6); c.lineTo(tx - 9, ty - 2); c.moveTo(tx + 1, ty + 4); c.lineTo(tx + 10, ty - 3); c.stroke();
    const rnd = seeded(hash(`${o.x},${o.y}`) + 3);
    const cols = dark > 0.3 ? ['#3d5245', '#46604f', '#33473b'] : ['#8fae8c', '#9fbd98', '#7c9b7a', '#a9c4a1'];
    for (let k = 0; k < 16; k++) {
      const a = rnd() * Math.PI * 2, r = 4 + rnd() * 15;
      c.fillStyle = cols[k % cols.length];
      c.beginPath(); c.ellipse(tx + Math.cos(a) * r, ty - 8 + Math.sin(a) * r * 0.55, 8 + rnd() * 5, 5 + rnd() * 3, 0, 0, Math.PI * 2); c.fill();
    }
  }
  function drawBougain(c, o) {
    const x = o.x + 0.5, y = o.y + 0.5;
    floorEllipse(c, x + 0.08, y + 0.08, 0.42, 'rgba(30,40,20,.18)', 0.003, 0.9);
    const [cx, cy] = P(x, y, 0.45);
    const rnd = seeded(hash(`${o.x}|${o.y}`) + 11);
    for (let k = 0; k < 10; k++) { c.fillStyle = k % 2 ? '#4f7d3c' : '#5f8f47'; c.beginPath(); c.ellipse(cx + (rnd() - 0.5) * 26, cy + (rnd() - 0.5) * 12, 9, 6, 0, 0, Math.PI * 2); c.fill(); }
    for (let k = 0; k < 26; k++) { c.fillStyle = ['#e8559c', '#f06bb0', '#d6418a', '#ff8fc8'][k % 4]; c.beginPath(); c.arc(cx + (rnd() - 0.5) * 30, cy + (rnd() - 0.5) * 16 - 4, 1.8 + rnd() * 1.6, 0, Math.PI * 2); c.fill(); }
  }
  function drawVPot(c, o) {
    const x = o.x + 0.5, y = o.y + 0.5;
    floorEllipse(c, x + 0.06, y + 0.06, 0.26, 'rgba(30,20,10,.18)', 0.003, 0.9);
    cyl(c, x, y, 0, 0.22, 0.38, '#c56b3e', '#a9552f');
    cyl(c, x, y, 0.38, 0.26, 0.06, '#d47a4a', '#8a4526');
    const [px, py] = P(x, y, 0.44);
    const flower = ['#e63946', '#ffffff', '#f4a261'][(o.v || 0) % 3];
    for (let k = 0; k < 7; k++) { c.fillStyle = '#4f7d3c'; c.beginPath(); c.ellipse(px + (k - 3) * 3.5, py - 3 - (k % 2) * 3, 4.5, 3, 0, 0, Math.PI * 2); c.fill(); }
    for (let k = 0; k < 6; k++) { c.fillStyle = flower; c.beginPath(); c.arc(px + (k - 2.5) * 4.2, py - 6 - (k % 3) * 2, 2.2, 0, Math.PI * 2); c.fill(); }
  }
  function drawVLamp(c, o, dark) {
    const x = o.x + 0.5, y = o.y + 0.5;
    floorEllipse(c, x + 0.05, y + 0.05, 0.18, 'rgba(20,20,30,.2)', 0.003, 0.9);
    cyl(c, x, y, 0, 0.12, 0.12, '#2a2c36', '#3a3d4a', null);
    cyl(c, x, y, 0.12, 0.045, 1.85, '#24262f', '#32353f', null);
    box(c, x - 0.13, y - 0.13, 1.95, 0.26, 0.26, 0.04, { base: '#2a2c36', hi: false });
    const on = dark > 0.25;
    box(c, x - 0.1, y - 0.1, 1.99, 0.2, 0.2, 0.3, { base: on ? '#ffe2a0' : '#d7e4ea', top: '#2a2c36', south: on ? '#ffd27a' : '#c9d8df', east: on ? '#f5c060' : '#b9c9d0', hi: false });
    poly(c, [P(x - 0.14, y - 0.14, 2.29), P(x + 0.14, y - 0.14, 2.29), P(x + 0.14, y + 0.14, 2.29), P(x - 0.14, y + 0.14, 2.29)], '#2a2c36', null);
    const [tx, ty] = P(x, y, 2.29); c.fillStyle = '#2a2c36'; c.beginPath(); c.moveTo(tx - 6, ty); c.lineTo(tx, ty - 6); c.lineTo(tx + 6, ty); c.fill();
  }
  function drawVHouse(c, o, dark) {
    const { x, y, w, d } = o, v = o.v || 0, h = v === 1 ? 2.5 : 1.9;
    floorShadow(c, x + 0.05, y + 0.1, w - 0.1, d - 0.1, 0.16);
    const wall = { base: '#f7f3ec', top: '#fbf9f4', south: '#f1ebe1', east: '#dfd6c8', hi: 'rgba(255,255,255,.6)' };
    box(c, x + 0.05, y + 0.05, 0, w - 0.1, d - 0.1, h, wall, 'rgba(120,110,90,.25)');
    // parapet on the roof
    box(c, x + 0.05, y + d - 0.17, h, w - 0.1, 0.12, 0.22, wall, 'rgba(120,110,90,.25)');
    box(c, x + w - 0.17, y + 0.05, h, 0.12, d - 0.1, 0.22, wall, 'rgba(120,110,90,.25)');
    const blue = '#2a6db0', glass = dark > 0.3 ? 'rgba(255,200,110,.85)' : '#bfe3ff';
    const S = southFace(x + 0.05, y + d - 0.05, 0, w - 0.1, h);
    const n = Math.max(1, Math.round(w - 0.1));
    // a blue door, windows with shutters
    faceRect(c, S, 0.12, 0, 0.18, 0.52, blue, 'rgba(10,30,70,.4)');
    faceRect(c, S, 0.13, 0.5, 0.16, 0.06, '#f7f3ec');
    for (let i = 1; i < n; i++) {
      const u = i / n + 0.05;
      faceRect(c, S, u, 0.38, 0.16, 0.26, blue);
      faceRect(c, S, u + 0.02, 0.4, 0.12, 0.22, glass);
    }
    if (v === 1) for (let i = 0; i < n; i++) { const u = i / n + 0.08; faceRect(c, S, u, 0.72, 0.16, 0.18, blue); faceRect(c, S, u + 0.02, 0.735, 0.12, 0.15, glass); }
    const E = eastFace(x + w - 0.05, y + 0.05, 0, d - 0.1, h);
    for (let i = 0; i < Math.round(d - 0.1); i++) { const u = i / Math.max(1, Math.round(d - 0.1)) + 0.12; faceRect(c, E, u, 0.42, 0.2, 0.26, blue); faceRect(c, E, u + 0.025, 0.44, 0.15, 0.22, glass); }
    if (v === 0) {
      // the blue dome with a little bell arch
      const cx = x + w / 2, cy = y + d / 2;
      cyl(c, cx, cy, h, 0.62, 0.3, '#f4efe6', '#fbf9f4', 'rgba(120,110,90,.25)');
      const [dx, dy] = P(cx, cy, h + 0.3), rx = 0.62 * HX * 1.41;
      const g = c.createRadialGradient(dx - rx * 0.35, dy - rx * 0.6, 2, dx, dy - rx * 0.3, rx * 1.2);
      g.addColorStop(0, '#5ba0e6'); g.addColorStop(0.6, '#2563a8'); g.addColorStop(1, '#173f73');
      c.fillStyle = g; c.beginPath(); c.ellipse(dx, dy, rx, rx * 0.5, 0, 0, Math.PI); c.lineTo(dx - rx, dy); c.ellipse(dx, dy, rx, rx * 0.95, 0, Math.PI, 0); c.fill();
      c.fillStyle = '#d9a441'; c.fillRect(dx - 1, dy - rx * 0.95 - 9, 2, 9); c.fillRect(dx - 4, dy - rx * 0.95 - 6, 8, 2);
    }
    if (v === 2) {
      // outside stairs up to a roof terrace
      for (let k = 0; k < 5; k++) box(c, x + w - 0.05, y + 0.25 + k * 0.38, 0, 0.32, 0.38, (k + 1) * (h / 5), { base: '#efe9df', hi: false }, 'rgba(120,110,90,.2)');
      cyl(c, x + 0.7, y + 0.7, h, 0.18, 0.28, '#c56b3e', '#a9552f');
      const [px, py] = P(x + 0.7, y + 0.7, h + 0.28); c.fillStyle = '#4f7d3c'; c.beginPath(); c.arc(px, py - 4, 7, 0, Math.PI * 2); c.fill();
    }
    // bougainvillea over a corner
    const rnd = seeded(hash(`${x}:${y}`) + 5);
    const [bx, by] = P(x + w - 0.05, y + d - 0.05, h);
    for (let k = 0; k < 22; k++) { c.fillStyle = ['#e8559c', '#f06bb0', '#4f7d3c', '#d6418a'][k % 4]; c.beginPath(); c.arc(bx + (rnd() - 0.6) * 22, by + rnd() * 26, 1.8 + rnd() * 1.8, 0, Math.PI * 2); c.fill(); }
  }
  function drawVCompany(c, o, dark) {
    const { x, y, w, d } = o, H = 4.4;
    const night = dark > 0.3;
    floorShadow(c, x, y + 0.1, w, d, 0.18);
    box(c, x, y, 0, w, d, 0.4, { base: '#ddd4c3', top: '#e6dece' });                    // plinth
    box(c, x + 0.08, y + 0.05, 0.4, w - 0.16, d - 0.1, H - 0.4, MARBLE, 'rgba(120,110,90,.25)');
    const S = southFace(x + 0.08, y + d - 0.05, 0.4, w - 0.16, H - 0.4);
    const glass = night ? 'rgba(255,196,110,.92)' : '#a9cbe6';
    for (let i = 0; i < w - 0.16; i++) {
      const u0 = i / (w - 0.16), du = 1 / (w - 0.16);
      if (x + 0.08 + i >= 9.6 && x + 0.08 + i <= 15.4) continue;   // the portico stands here
      for (const [v0, vh] of [[0.12, 0.26], [0.5, 0.26]]) {
        faceRect(c, S, u0 + du * 0.25, v0, du * 0.5, vh, glass, 'rgba(80,70,50,.35)');
        poly(c, [S(u0 + du * 0.25, v0 + vh), S(u0 + du * 0.5, v0 + vh + 0.05), S(u0 + du * 0.75, v0 + vh)], MARBLE.top, 'rgba(80,70,50,.3)');
        faceRect(c, S, u0 + du * 0.49, v0, du * 0.02, vh, 'rgba(255,255,255,.55)');
      }
      faceRect(c, S, u0 - du * 0.06, 0, du * 0.12, 0.84, '#f3eee4');            // pilaster
    }
    faceRect(c, S, 0, 0.84, 1, 0.04, GOLD);
    faceRect(c, S, 0, 0.88, 1, 0.12, '#f3eee4', 'rgba(120,110,90,.25)');
    for (let u = 0.01; u < 1; u += 0.02) faceRect(c, S, u, 0.905, 0.008, 0.07, 'rgba(140,120,90,.35)');   // dentils
    const E = eastFace(x + w - 0.08, y + 0.05, 0.4, d - 0.1, H - 0.4);
    for (let i = 0; i < d - 0.1; i++) { const u0 = i / (d - 0.1), du = 1 / (d - 0.1); faceRect(c, E, u0 + du * 0.25, 0.3, du * 0.5, 0.3, glass, 'rgba(80,70,50,.35)'); }
    // the tower rising behind, on up to the office in the clouds
    box(c, x + 5, y + 0.3, H, 7, 2, 1.6, MARBLE, 'rgba(120,110,90,.25)');
    const T = southFace(x + 5, y + 2.3, H, 7, 1.6);
    for (let i = 0; i < 7; i++) faceRect(c, T, i / 7 + 0.03, 0.15, 0.08, 0.7, '#f3eee4');
    for (let i = 0; i < 7; i++) faceRect(c, T, i / 7 + 0.07, 0.25, 0.05, 0.5, night ? 'rgba(255,196,110,.9)' : 'rgba(80,110,150,.45)');
    faceRect(c, T, 0, 0.9, 1, 0.1, GOLD);
  }
  function drawVPortico(c, o, ctx) {
    const { x, y, w } = o, name = o.name || 'Office';
    const night = ctx.dark > 0.3;
    // recessed lift doors in gold on the facade, a lit floor sign above
    const D = southFace(x + 2.25, y + 0.08, 0, 1.5, 2.2);
    faceRect(c, D, -0.08, 0, 1.16, 1.05, '#cdbfa6');
    faceRect(c, D, 0, 0, 0.5, 0.95, '#d9a441', 'rgba(90,60,10,.5)');
    faceRect(c, D, 0.5, 0, 0.5, 0.95, '#e2b252', 'rgba(90,60,10,.5)');
    for (const u of [0.1, 0.6]) faceRect(c, D, u, 0.15, 0.3, 0.65, null, 'rgba(255,240,200,.45)');
    faceRect(c, D, 0.3, 0.98, 0.4, 0.08, night ? '#1a1206' : '#2a1d08');
    faceText(c, southFace(x + 2.25 + 0.45, y + 0.08, 2.15, 0.6, 0.16), [{ text: '▲ ▼', size: 110, y: 130, color: '#ffc845', align: 'center' }]);
    // steps
    for (let k = 0; k < 3; k++) box(c, x - 0.2 + k * 0.1, y + 0.55 + k * 0.15, 0, w + 0.4 - k * 0.2, 0.45 - k * 0.15, 0.06 * (3 - k), { base: '#ece5d8', top: '#f5f0e6' }, 'rgba(120,110,90,.2)');
    // columns, entablature with the company name, pediment
    for (let i = 0; i < w; i++) drawColumn(c, x + 0.5 + i, y + 0.7, 0.18, 2.75, 0.15);
    box(c, x - 0.1, y + 0.1, 2.93, w + 0.2, 0.9, 0.4, MARBLE, 'rgba(120,110,90,.3)');
    const Fz = southFace(x - 0.1, y + 1.0, 2.93, w + 0.2, 0.4);
    faceRect(c, Fz, 0, 0.1, 1, 0.06, GOLD);
    faceRect(c, Fz, 0.18, 0.2, 0.64, 0.62, '#f8f3e8', 'rgba(196,148,60,.7)');
    faceText(c, Fz, [{ text: name, size: 140, y: 150, color: '#7a5512', align: 'center' }], 170);
    poly(c, [P(x - 0.15, y + 1.0, 3.33), P(x + w + 0.15, y + 1.0, 3.33), P(x + w / 2, y + 1.0, 4.15)], MARBLE.top, 'rgba(120,110,90,.4)');
    poly(c, [P(x + 0.3, y + 1.0, 3.42), P(x + w - 0.3, y + 1.0, 3.42), P(x + w / 2, y + 1.0, 3.98)], '#efe8da', 'rgba(196,148,60,.6)');
    const [sx, sy] = P(x + w / 2, y + 1.0, 3.62);
    c.fillStyle = GOLD; c.beginPath(); c.arc(sx, sy, 5, 0, Math.PI * 2); c.fill();
    for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; c.fillRect(sx + Math.cos(a) * 7 - 1, sy + Math.sin(a) * 4 - 1, 2, 2); }
    // brass lanterns either side of the doors
    for (const lx of [x + 1.2, x + w - 1.2]) {
      const [px, py] = P(lx, y + 0.12, 2.1);
      c.fillStyle = '#3a2c18'; c.fillRect(px - 1, py - 10, 2, 10);
      c.fillStyle = night ? '#ffd27a' : '#f3e2b8'; c.beginPath(); c.ellipse(px, py + 3, 4, 6, 0, 0, Math.PI * 2); c.fill();
    }
  }
  function drawVFountain(c, o, t) {
    const cx = o.x + 1, cy = o.y + 1;
    // a ring of blue mosaic round the basin
    floorEllipse(c, cx, cy, 1.0, 'rgba(60,110,170,.25)', 0.003, 1);
    floorEllipse(c, cx, cy, 0.93, '#f3efe6', 0.004, 1);
    cyl(c, cx, cy, 0, 0.85, 0.38, '#ece6da', '#f6f2ea', 'rgba(120,110,90,.3)');
    floorEllipse(c, cx, cy, 0.74, '#5fb4e0', 0.36, 1);
    floorEllipse(c, cx, cy, 0.6, '#7ccaf0', 0.361, 1);
    cyl(c, cx, cy, 0.36, 0.14, 0.62, '#ece6da', '#f6f2ea', 'rgba(120,110,90,.3)');
    cyl(c, cx, cy, 0.98, 0.38, 0.1, '#ece6da', '#f6f2ea', 'rgba(120,110,90,.3)');
    floorEllipse(c, cx, cy, 0.3, '#7ccaf0', 1.08, 1);
    cyl(c, cx, cy, 1.08, 0.06, 0.32, '#ece6da', '#f6f2ea', null);
    // water: arcs from the top bowl, ripples, glints that move
    const [tx, ty] = P(cx, cy, 1.42);
    c.strokeStyle = 'rgba(220,245,255,.85)'; c.lineWidth = 1.4;
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2, ex = Math.cos(a) * 0.55, ey = Math.sin(a) * 0.55;
      const [ax, ay] = P(cx + ex, cy + ey, 0.38);
      c.beginPath(); c.moveTo(tx, ty); c.quadraticCurveTo((tx + ax) / 2 + Math.cos(a) * 6, ty - 10, ax, ay); c.stroke();
    }
    const ph = REDUCED ? 0 : t * 2.2;
    c.strokeStyle = 'rgba(255,255,255,.6)'; c.lineWidth = 0.9;
    for (let k = 0; k < 2; k++) {
      const r = 0.25 + (((ph * 0.35 + k * 0.5) % 1) * 0.45);
      const [rx0, ry0] = P(cx, cy, 0.362);
      c.beginPath(); c.ellipse(rx0, ry0, r * HX * 1.41, r * HY * 1.41, 0, 0, Math.PI * 2); c.stroke();
    }
    c.fillStyle = 'rgba(255,255,255,.9)';
    for (let k = 0; k < 6; k++) { const a = k * 1.7 + ph; const [gx, gy] = P(cx + Math.cos(a) * 0.5, cy + Math.sin(a) * 0.5, 0.37); c.fillRect(gx - 1, gy - 0.5, 2, 1); }
  }
  function drawVParasol(c, o, dark) {
    const x = o.x + 0.5, y = o.y + 0.5;
    floorEllipse(c, x + 0.1, y + 0.1, 0.55, 'rgba(30,30,40,.14)', 0.003, 0.9);
    cyl(c, x, y, 0, 0.05, 0.7, '#e9e4da', '#f2eee6', null);
    cyl(c, x, y, 0.7, 0.32, 0.04, '#f2eee6', '#fbf9f4');
    cyl(c, x, y, 0.74, 0.025, 1.3, '#8a6a46', '#9a7a56', null);
    const [px, py] = P(x, y, 2.05), r = 0.75 * HX * 1.41;
    for (let k = 0; k < 8; k++) {
      const a0 = (k / 8) * Math.PI * 2, a1 = ((k + 1) / 8) * Math.PI * 2;
      c.fillStyle = k % 2 ? '#f7f5f0' : (dark > 0.3 ? '#2a4f86' : '#2f6fb3');
      c.beginPath(); c.moveTo(px, py - 8); c.lineTo(px + Math.cos(a0) * r, py + Math.sin(a0) * r * 0.5); c.lineTo(px + Math.cos(a1) * r, py + Math.sin(a1) * r * 0.5); c.closePath(); c.fill();
    }
    cyl(c, x, y, 0.72, 0.06, 0.06, '#e63946', '#ff6b6b', null);   // a glass of something on the table
  }
  function drawVMail(c, o, off) {
    const x = o.x + 0.5, y = o.y + 0.5;
    cyl(c, x, y, 0, 0.04, 0.85, '#3a3d4a', '#4a4d5a', null);
    box(c, x - 0.14, y - 0.2, 0.85, 0.28, 0.4, 0.26, { base: '#2f6fb3', top: '#3d82c8' });
    const waiting = off.review && (off.review.review || off.review.blocked || 0) > 0;
    const [fx, fy] = P(x + 0.15, y + 0.1, 0.95);
    c.fillStyle = '#3a3d4a'; c.fillRect(fx, waiting ? fy - 14 : fy - 2, 1.6, waiting ? 14 : 2);
    c.fillStyle = '#e63946';
    if (waiting) c.fillRect(fx + 1.6, fy - 14, 7, 5); else c.fillRect(fx - 7, fy - 2, 7, 3);
  }
  function drawVKitchen(c, o, dark) {
    const { x, y, w } = o;
    box(c, x + 0.02, y + 0.05, 0, w - 1.0, 0.72, 0.86, { base: '#f4f0e8', top: '#cfc6b6', south: '#efe9df', east: '#ded6c8' });
    const S = southFace(x + 0.02, y + 0.77, 0, w - 1.0, 0.86);
    for (let i = 0; i < 4; i++) faceRect(c, S, i / 4 + 0.02, 0.06, 0.21, 0.72, null, 'rgba(120,110,90,.35)');
    for (let i = 0; i < 4; i++) faceRect(c, S, i / 4 + 0.09, 0.62, 0.07, 0.03, '#b89a6a');
    // blue and white tiles on the wall above the counter
    const B = southFace(x + 0.02, y + 0.001, 0.86, w - 1.0, 0.5);
    for (let i = 0; i < 8; i++) for (let j = 0; j < 2; j++) faceRect(c, B, i / 8, j / 2, 1 / 8, 1 / 2, (i + j) % 2 ? '#2f6fb3' : '#eef4fb', 'rgba(255,255,255,.4)');
    // sink, hob with a pot, herbs
    quad(c, [x + 0.25, y + 0.2, 0.861], [x + 0.75, y + 0.2, 0.861], [x + 0.75, y + 0.55, 0.861], [x + 0.25, y + 0.55, 0.861], '#aeb5bd', 'rgba(60,70,80,.4)');
    box(c, x + 1.1, y + 0.2, 0.86, 0.6, 0.4, 0.02, { base: '#2b2d35', hi: false });
    cyl(c, x + 1.4, y + 0.4, 0.88, 0.14, 0.14, '#c0392b', '#d5503f');
    cyl(c, x + 1.85, y + 0.35, 0.86, 0.07, 0.1, '#c56b3e', '#a9552f', null);
    const [hx, hy] = P(x + 1.85, y + 0.35, 0.96); c.fillStyle = '#4f9a3c'; c.beginPath(); c.arc(hx, hy - 3, 5, 0, Math.PI * 2); c.fill();
    // the fridge at the end
    box(c, x + w - 0.95, y + 0.05, 0, 0.88, 0.75, 1.95, { base: '#eef0f2', top: '#f7f8f9', south: '#e6e9ec', east: '#d3d8dd' });
    const Fr = southFace(x + w - 0.95, y + 0.8, 0, 0.88, 1.95);
    faceRect(c, Fr, 0, 0.62, 1, 0.012, 'rgba(90,100,110,.5)');
    faceRect(c, Fr, 0.08, 0.68, 0.04, 0.2, '#9aa3ad'); faceRect(c, Fr, 0.08, 0.3, 0.04, 0.22, '#9aa3ad');
    faceRect(c, Fr, 0.45, 0.72, 0.2, 0.12, '#ffd166'); faceRect(c, Fr, 0.7, 0.75, 0.14, 0.1, '#6fd3b8');   // magnets
  }
  function drawVBed(c, o) {
    const { x, y } = o;
    floorShadow(c, x + 0.05, y + 0.1, 1.9, 1.85, 0.14);
    box(c, x + 0.02, y + 0.06, 0, 0.12, 1.9, 1.05, { base: '#8a5c3a', top: '#a0704c', east: '#7a4e30' });   // headboard
    box(c, x + 0.14, y + 0.08, 0, 1.81, 1.85, 0.32, { base: '#8a5c3a', top: '#9a6a46' });
    box(c, x + 0.1, y + 0.13, 0.32, 1.8, 1.75, 0.2, { base: '#f7f5f0', top: '#ffffff' });
    box(c, x + 0.7, y + 0.13, 0.52, 1.25, 1.75, 0.08, { base: '#2f6fb3', top: '#3d82c8', south: '#2a62a0', east: '#244f85' });   // blanket
    quad(c, [x + 0.7, y + 0.13, 0.605], [x + 0.9, y + 0.13, 0.605], [x + 0.9, y + 1.88, 0.605], [x + 0.7, y + 1.88, 0.605], '#f7f5f0', null);
    for (const py of [y + 0.3, y + 1.05]) box(c, x + 0.18, py, 0.52, 0.45, 0.65, 0.14, { base: '#fffdf8', top: '#ffffff', south: '#f1ece2', east: '#e6dfd2' });
  }
  // the blanket over someone lying in the bed (drawn with them, so it covers them)
  function drawBedCover(c, bx, by) {
    box(c, bx + 0.62, by + 0.2, 0.6, 1.33, 1.6, 0.1, { base: '#2f6fb3', top: '#3d82c8', south: '#2a62a0', east: '#244f85' });
    quad(c, [bx + 0.62, by + 0.2, 0.705], [bx + 0.82, by + 0.2, 0.705], [bx + 0.82, by + 1.8, 0.705], [bx + 0.62, by + 1.8, 0.705], '#f7f5f0', null);
  }
  function drawVNight(c, o, dark) {
    const x = o.x + 0.5, y = o.y + 0.5;
    box(c, x - 0.3, y - 0.3, 0, 0.6, 0.6, 0.5, { base: '#9a6a46', top: '#a87650' });
    cyl(c, x, y, 0.5, 0.08, 0.04, '#d9a441', '#e7b85a', null);
    cyl(c, x, y, 0.54, 0.02, 0.3, '#d9a441', '#d9a441', null);
    const [lx, ly] = P(x, y, 0.84);
    c.fillStyle = dark > 0.3 ? '#ffe2a0' : '#f3e7cf'; c.beginPath(); c.moveTo(lx - 7, ly + 6); c.lineTo(lx + 7, ly + 6); c.lineTo(lx + 4, ly - 4); c.lineTo(lx - 4, ly - 4); c.closePath(); c.fill();
  }
  function drawVPlant(c, o) {
    const x = o.x + 0.5, y = o.y + 0.5;
    cyl(c, x, y, 0, 0.18, 0.32, '#f4efe7', '#e6dfd3');
    const [px, py] = P(x, y, 0.32);
    c.strokeStyle = '#3f7a3a'; c.lineWidth = 2;
    for (let k = 0; k < 7; k++) { const a = -Math.PI / 2 + (k - 3) * 0.32; c.beginPath(); c.moveTo(px, py); c.quadraticCurveTo(px + Math.cos(a) * 10, py - 14, px + Math.cos(a) * 16, py - 20 - (k % 2) * 6); c.stroke(); }
  }
  // Hermes' stall: a striped awning, shelves of glowing potions and scrolls (the plugins), a counter, a sign
  function drawVShop(c, o, dark) {
    const { x, y, w, d } = o, night = dark > 0.3;
    floorShadow(c, x + 0.05, y + 0.1, w - 0.1, d - 0.1, 0.14);
    box(c, x + 0.05, y + 0.05, 0, w - 0.1, d - 0.1, 0.15, { base: '#e6dfd1', top: '#f1ece2' });
    box(c, x + 0.1, y + 0.1, 0.15, w - 0.2, 0.25, 2.2, { base: '#f3ead8', top: '#fbf6ec', south: '#efe4cf', east: '#ddd0b8' });
    box(c, x + 0.1, y + 0.1, 0.15, 0.2, d - 0.5, 2.2, { base: '#f3ead8', top: '#fbf6ec', south: '#efe4cf', east: '#e4d8c2' });
    const B = southFace(x + 0.1, y + 0.35, 0.15, w - 0.2, 2.2);
    faceRect(c, B, 0, 0.9, 1, 0.04, '#2f6fb3');
    // three shelves of wares
    const glow = ['#7ce0ff', '#ffd166', '#c39bff', '#7fe08a', '#ff8fb8', '#ffb36b'];
    for (const [k, sz] of [[0, 0.55], [1, 1.05], [2, 1.55]]) {
      box(c, x + 0.35, y + 0.35, sz, w - 0.6, 0.3, 0.05, { base: '#8a5c3a', top: '#a0704c', hi: false });
      for (let i = 0; i < 9; i++) {
        const px = x + 0.5 + i * ((w - 0.9) / 8.5), py = y + 0.5, z = sz + 0.05, h = hash(`${k}:${i}`);
        if ((i + k) % 3 === 0) {          // a rolled scroll tied with a ribbon
          box(c, px - 0.08, py - 0.05, z, 0.16, 0.1, 0.1, { base: '#f4ead2', top: '#fff6df', hi: false });
          const [rx, ry] = P(px, py + 0.05, z + 0.05); c.fillStyle = '#c0392b'; c.fillRect(rx - 0.6, ry - 3, 1.2, 4);
        } else {                          // a potion bottle that glows
          const col = glow[h % glow.length];
          cyl(c, px, py, z, 0.065, 0.16 + (h % 3) * 0.04, col, shade(col, 0.3), 'rgba(40,30,60,.35)');
          cyl(c, px, py, z + 0.16 + (h % 3) * 0.04, 0.025, 0.05, '#c9b48a', '#e2d2ad', null);
          if (night) { const [gx, gy] = P(px, py, z + 0.1); c.fillStyle = rgba(col, 0.35); c.beginPath(); c.arc(gx, gy - 2, 6, 0, Math.PI * 2); c.fill(); }
        }
      }
    }
    // the counter with a crystal orb, a ledger and a little pair of scales
    box(c, x + 0.4, y + 1.85, 0.15, w - 0.8, 0.55, 0.75, { base: '#2f6fb3', top: '#c69a6c', south: '#2a62a0', east: '#244f85' });
    const C = southFace(x + 0.4, y + 2.4, 0.15, w - 0.8, 0.75);
    faceRect(c, C, 0, 0.82, 1, 0.05, GOLDEN);
    faceRect(c, C, 0, 0.12, 1, 0.04, GOLDEN);
    cyl(c, x + 1.0, y + 2.1, 0.9, 0.1, 0.04, '#d9a441', '#e7b85a', null);
    const [ox, oy] = P(x + 1.0, y + 2.1, 1.08), og = c.createRadialGradient(ox - 2, oy - 3, 1, ox, oy, 7);
    og.addColorStop(0, '#f3e8ff'); og.addColorStop(0.5, '#a07bff'); og.addColorStop(1, '#5a3cb8');
    c.fillStyle = og; c.beginPath(); c.arc(ox, oy, 6.5, 0, Math.PI * 2); c.fill();
    box(c, x + 1.7, y + 1.95, 0.9, 0.5, 0.32, 0.03, { base: '#7a4e30', top: '#f6efe0', hi: false });
    const [lx, ly] = P(x + 1.95, y + 2.1, 0.94); c.strokeStyle = 'rgba(80,60,40,.5)'; c.lineWidth = 0.6; c.beginPath(); for (let k = 0; k < 3; k++) { c.moveTo(lx - 6, ly - 2 + k * 2); c.lineTo(lx + 6, ly + 1 + k * 2); } c.stroke();
    const [sx2, sy2] = P(x + 3.0, y + 2.1, 0.9), [, ty2] = P(x + 3.0, y + 2.1, 1.3);
    c.strokeStyle = '#d9a441'; c.lineWidth = 1.2; c.beginPath(); c.moveTo(sx2, sy2); c.lineTo(sx2, ty2); c.moveTo(sx2 - 8, ty2 + 2); c.lineTo(sx2 + 8, ty2 - 2); c.stroke();
    for (const dx of [-8, 8]) { c.fillStyle = '#d9a441'; c.beginPath(); c.ellipse(sx2 + dx, ty2 + 6 - dx * 0.25, 3.5, 1.4, 0, 0, Math.PI * 2); c.fill(); }
    // corner columns and the striped awning
    for (const cx of [x + 0.3, x + w - 0.3]) drawColumn(c, cx, y + d - 0.25, 0.15, 2.05, 0.11);
    const stripes = 8, zb = 2.4, zf = 2.0;
    for (let i = 0; i < stripes; i++) {
      const u0 = x + (w * i) / stripes, u1 = x + (w * (i + 1)) / stripes;
      quad(c, [u0, y + 0.05, zb], [u1, y + 0.05, zb], [u1, y + d + 0.15, zf], [u0, y + d + 0.15, zf], i % 2 ? '#f7f5f0' : (night ? '#2a4f86' : '#2f6fb3'), 'rgba(20,40,80,.25)', 0.5);
      const [a0, a1] = [P(u0, y + d + 0.15, zf), P(u1, y + d + 0.15, zf)], [m0] = [P((u0 + u1) / 2, y + d + 0.15, zf - 0.22)];
      poly(c, [a0, a1, m0], i % 2 ? '#ece8df' : (night ? '#24467a' : '#2a62a0'), 'rgba(20,40,80,.25)', 0.5);
    }
    // sign over the awning
    box(c, x + 1.0, y + d - 0.05, 2.1, 2.0, 0.08, 0.5, { base: '#16233f', top: '#1f2f52', south: '#16233f', east: '#0f1a30', hi: 'rgba(217,164,65,.8)' });
    const S = southFace(x + 1.0, y + d + 0.03, 2.1, 2.0, 0.5);
    faceRect(c, S, 0.02, 0.06, 0.96, 0.88, null, 'rgba(217,164,65,.8)');
    faceText(c, S, [{ text: 'ร้านเฮอร์มีส', size: 70, y: 112, color: '#ffc845', align: 'center' }], 170);
    for (const sgn of [-1, 1]) { const [wx, wy] = P(x + 2.0 + sgn * 0.82, y + d + 0.03, 2.35); c.fillStyle = '#ffffff'; c.beginPath(); c.moveTo(wx, wy); c.quadraticCurveTo(wx + sgn * 7, wy - 7, wx + sgn * 9, wy - 3); c.quadraticCurveTo(wx + sgn * 6, wy - 2, wx, wy + 1); c.fill(); }
    // brass lanterns at the corners
    for (const cx of [x + 0.3, x + w - 0.3]) { const [px, py] = P(cx, y + d - 0.1, 1.85); c.fillStyle = '#3a2c18'; c.fillRect(px - 0.8, py - 7, 1.6, 7); c.fillStyle = night ? '#ffd27a' : '#f3e2b8'; c.beginPath(); c.ellipse(px, py + 3, 3.4, 5, 0, 0, Math.PI * 2); c.fill(); }
  }
  // the TV at home: the team at a glance (who works, who waits for you), drawn on the screen face
  function drawHomeTv(c, o, off, t) {
    const { x, y } = o;
    box(c, x + 0.05, y + 0.25, 0, 1.9, 0.55, 0.42, { base: '#8a5c3a', top: '#9a6a46' });
    box(c, x + 0.15, y + 0.42, 0.45, 1.7, 0.08, 1.02, { base: '#15171d', top: '#22252d', south: '#101216', east: '#1b1e25', hi: false });
    const F = southFace(x + 0.2, y + 0.5, 0.5, 1.6, 0.92);
    faceRect(c, F, 0, 0, 1, 1, '#0e1b33');
    const ag = [...off.agents.values()];
    const rv = off.review || {};
    const lines = [{ text: `ทีม ${ag.filter((a) => a.status === 'working').length}/${ag.length} คนทำงาน${rv.review ? ` · รอตรวจ ${rv.review}` : ''}`, size: 15, y: 24, color: rv.review ? '#ffc845' : '#9fd8ff' }];
    ag.slice(0, 6).forEach((a, i) => {
      const st = a.status === 'working' ? (a.activity === 'ask' ? '✋ รออนุญาต' : 'กำลังทำงาน') : a.status === 'error' ? 'มีปัญหา' : 'ว่าง';
      lines.push({ text: `● ${a.name}  ${st}`, size: 13, y: 50 + i * 21, color: a.status === 'working' ? '#bff5cf' : a.status === 'error' ? '#ff9aa4' : '#c8d2e6' });
    });
    faceText(c, F, lines, 170);
    ag.slice(0, 6).forEach((a, i) => { faceRect(c, F, 0.07, (170 - 50 - i * 21 - 1) / 170, 0.03, 0.06, a.look && a.look.shirt ? a.look.shirt : '#ffc845'); });
    if (!REDUCED) faceRect(c, F, 0, ((t * 0.25) % 1), 1, 0.02, 'rgba(160,220,255,.08)');
    faceRect(c, F, 0.02, 0.86, 0.3, 0.1, 'rgba(255,255,255,.06)');
  }
  // the lift in the office corridor: marble frame against the west wall, gold doors facing east
  function drawElevator(c, o, ctx) {
    const x = o.x, y = o.y;
    box(c, x, y + 0.02, 0, 0.32, 0.96, 2.7, MARBLE, 'rgba(120,110,90,.3)');
    const E = eastFace(x + 0.32, y + 0.02, 0, 0.96, 2.7);
    faceRect(c, E, 0.1, 0, 0.8, 0.82, '#cdbfa6');
    faceRect(c, E, 0.14, 0, 0.36, 0.78, '#d9a441', 'rgba(90,60,10,.5)');
    faceRect(c, E, 0.5, 0, 0.36, 0.78, '#e2b252', 'rgba(90,60,10,.5)');
    for (const u of [0.2, 0.56]) faceRect(c, E, u, 0.12, 0.24, 0.55, null, 'rgba(255,240,200,.5)');
    faceRect(c, E, 0.3, 0.85, 0.4, 0.09, '#1a1206');
    faceText(c, eastFace(x + 0.321, y + 0.3, 2.28, 0.4, 0.26), [{ text: '▼ G', size: 100, y: 130, color: '#ffc845', align: 'center' }]);
    faceRect(c, E, 0.03, 0.36, 0.05, 0.1, '#3a2c18');
    faceRect(c, E, 0.04, 0.4, 0.03, 0.03, ctx.dark > 0.3 ? '#ffd27a' : '#f0c060');
  }

  /* ---------- the code brain: a holographic globe of the whole system, the centrepiece of your office ---------- */
  const GLOBE_PKG = ['#5ad7ff', '#ff7ad9', '#ffc845', '#7dffa8', '#b18cff', '#ff9a5a'];
  // who is on which file right now (working agents with a file open)
  function holoFocus(off) {
    const out = [];
    for (const a of off.agents.values()) {
      if (a.status !== 'working' || !a.focus || !a.focus.file) continue;
      out.push({ file: a.focus.file, edit: a.focus.edit, color: (a.look && a.look.shirt) || '#ffc845', id: a.id, name: a.name });
    }
    return out;
  }
  const holoHot = (off) => holoFocus(off).map((h) => h.id + h.file + (h.edit ? 1 : 0)).join();
  // parts of the code on the sphere: each system (api, web ...) gets a patch around its own direction; cached per map version
  function globeLayout(off) {
    if (off.globeL && off.globeL.ver === off.codemapVer) return off.globeL;
    const cm = off.codemap || {}, b = cm.brain;
    const nodes = b && b.nodes.length ? b.nodes.map((n) => ({ id: n.id, pkg: n.pkg, files: n.files }))
      : (cm.districts || []).map((d) => ({ id: d.name, pkg: d.name.split('/')[0], files: d.files }));
    const size = {};
    for (const n of nodes) size[n.pkg] = (size[n.pkg] || 0) + n.files;
    const pkgs = Object.keys(size).sort((x, y) => size[y] - size[x]);
    const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
    const L = { ver: off.codemapVer, nodes: [], links: [], by: new Map() };
    pkgs.forEach((pkg, i) => {
      const lon = (i / pkgs.length) * Math.PI * 2, lat = pkgs.length > 2 ? (i % 2 ? 0.4 : -0.3) : 0.1;
      const C = [Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon)];
      const E = norm([C[2], 0, -C[0]]), N = norm([C[1] * E[2] - C[2] * E[1], C[2] * E[0] - C[0] * E[2], C[0] * E[1] - C[1] * E[0]]);
      const list = nodes.filter((n) => n.pkg === pkg).sort((x, y) => y.files - x.files);
      const spread = Math.min(1.3, 0.3 + Math.sqrt(list.length) * 0.17);
      list.forEach((n, k) => {
        const r = spread * Math.sqrt((k + 0.5) / list.length), th = k * 2.39996;
        const v = norm([C[0] + (E[0] * Math.cos(th) + N[0] * Math.sin(th)) * r, C[1] + (E[1] * Math.cos(th) + N[1] * Math.sin(th)) * r, C[2] + (E[2] * Math.cos(th) + N[2] * Math.sin(th)) * r]);
        const node = { ...n, v, size: 1.3 + Math.min(2.4, Math.sqrt(n.files) * 0.26), col: GLOBE_PKG[i % GLOBE_PKG.length] };
        L.nodes.push(node); L.by.set(n.id, node);
      });
    });
    if (b) L.links = b.links.map((l) => ({ A: L.by.get(l.a), B: L.by.get(l.b), w: l.w, api: l.api, seed: (hash(l.a + l.b) % 1000) / 1000 })).filter((l) => l.A && l.B).sort((x, y) => y.w - x.w).slice(0, 90);
    off.globeL = L;
    return L;
  }
  function globeNodeOf(L, file) {
    let best = null;
    for (const n of L.nodes) if ((n.id === '' || file === n.id || file.startsWith(n.id + '/')) && (!best || n.id.length > best.id.length)) best = n;
    return best;
  }
  // screen geometry of the sphere for an object (shared by the drawing and the labels above it)
  function globeGeo(o) {
    const s = o.w / 3, cx = o.x + o.w / 2, cy = o.y + o.d / 2;
    const [lx, ly] = P(cx, cy, 0.78);
    const R = 1.12 * s * HX * 1.41;
    return { s, cx, cy, lx, ly, R, sx: lx, sy: ly - R - 16 * s };
  }
  function drawHoloGlobe(c, o, off, t) {
    const G = globeGeo(o), { s, cx, cy, lx, ly, R, sx, sy } = G;
    // pedestal: dark stone drum, gold band, a projector lens glowing up at the globe
    floorEllipse(c, cx + 0.08, cy + 0.1, 1.3 * s, 'rgba(18,14,28,.16)');
    cyl(c, cx, cy, 0, 1.18 * s, 0.18, '#2a3142', '#363e53');
    cyl(c, cx, cy, 0.18, 1.0 * s, 0.06, GOLD, '#3b4359', null);
    cyl(c, cx, cy, 0.24, 0.52 * s, 0.44, '#232a3a', '#2e3649', null);
    cyl(c, cx, cy, 0.68, 0.86 * s, 0.1, '#2b3346', '#121a2b', null);
    const lr = 0.86 * s * HX * 1.41;
    const lens = c.createRadialGradient(lx, ly, 0, lx, ly, lr);
    lens.addColorStop(0, 'rgba(190,245,255,.95)'); lens.addColorStop(0.35, 'rgba(90,215,255,.55)'); lens.addColorStop(1, 'rgba(90,215,255,0)');
    c.fillStyle = lens; c.beginPath(); c.ellipse(lx, ly, lr * 0.85, lr * 0.85 * (HY / HX), 0, 0, Math.PI * 2); c.fill();
    // light cone up into the sphere
    const cone = c.createLinearGradient(0, ly, 0, sy);
    cone.addColorStop(0, 'rgba(110,225,255,.32)'); cone.addColorStop(1, 'rgba(110,225,255,0)');
    c.fillStyle = cone; c.beginPath(); c.moveTo(lx - lr * 0.55, ly); c.lineTo(sx - R * 0.9, sy + R * 0.2); c.lineTo(sx + R * 0.9, sy + R * 0.2); c.lineTo(lx + lr * 0.55, ly); c.closePath(); c.fill();

    const rot = REDUCED ? 0.6 : t * 0.22, T = 0.38, cr = Math.cos(rot), sr = Math.sin(rot), cT = Math.cos(T), sT = Math.sin(T);
    const proj = (v) => {
      const x1 = v[0] * cr + v[2] * sr, z1 = -v[0] * sr + v[2] * cr, y1 = v[1];
      return [sx + x1 * R, sy - (y1 * cT - z1 * sT) * R, z1 * cT + y1 * sT];   // [screen x, screen y, depth: >0 faces you]
    };
    const ring = (pts, front) => {
      c.beginPath();
      let pen = false;
      for (const p of pts) { if ((p[2] >= 0) === front) { if (pen) c.lineTo(p[0], p[1]); else { c.moveTo(p[0], p[1]); pen = true; } } else pen = false; }
      c.stroke();
    };
    const wire = (front) => {
      c.lineWidth = foundry() ? 1.45 : 0.7; c.strokeStyle = front ? 'rgba(130,230,255,.42)' : 'rgba(130,230,255,.12)';
      for (const la of [-1.05, -0.52, 0, 0.52, 1.05]) {
        const pts = [];
        for (let i = 0; i <= 48; i++) { const a = (i / 48) * Math.PI * 2; pts.push(proj([Math.cos(la) * Math.sin(a), Math.sin(la), Math.cos(la) * Math.cos(a)])); }
        ring(pts, front);
      }
      for (let m = 0; m < 6; m++) {
        const lo = (m / 6) * Math.PI, pts = [];
        for (let i = 0; i <= 40; i++) { const a = (i / 40) * Math.PI * 2; pts.push(proj([Math.cos(a) * Math.sin(lo), Math.sin(a), Math.cos(a) * Math.cos(lo)])); }
        ring(pts, front);
      }
    };
    // an orbit ring around it, its back half behind the sphere
    const orbit = (front) => {
      c.save(); c.translate(sx, sy); c.rotate(-0.22);
      c.strokeStyle = front ? 'rgba(255,214,110,.55)' : 'rgba(255,214,110,.18)'; c.lineWidth = 1.1;
      c.beginPath(); c.ellipse(0, 0, R * 1.42, R * 0.34, 0, front ? 0 : Math.PI, front ? Math.PI : Math.PI * 2); c.stroke();
      for (let i = 0; i < 3; i++) {
        const a = (REDUCED ? i * 2.1 : t * 0.6 + i * 2.1) % (Math.PI * 2);
        if ((a < Math.PI) !== front) continue;
        c.fillStyle = '#ffe9a8'; c.beginPath(); c.arc(Math.cos(a) * R * 1.42, Math.sin(a) * R * 0.34, 1.8, 0, Math.PI * 2); c.fill();
      }
      c.restore();
    };
    const L = off.codemap ? globeLayout(off) : { nodes: [], links: [] };
    const focus = holoFocus(off), hot = new Map(), recent = new Map();
    for (const h of focus) { const n = globeNodeOf(L, h.file); if (n && !hot.has(n.id)) hot.set(n.id, h); }
    for (const rc of (off.codemap && off.codemap.recent) || []) { const n = globeNodeOf(L, rc.file); if (n && !recent.has(n.id)) { const a = off.agents.get(rc.agentId); recent.set(n.id, (a && a.look && a.look.shirt) || '#ffc845'); } }
    const pos = new Map(L.nodes.map((n) => [n.id, proj(n.v)]));
    const nerves = (front) => {
      for (const l of L.links) {
        const a = pos.get(l.A.id), b = pos.get(l.B.id), dep = (a[2] + b[2]) / 2;
        if ((dep >= 0) !== front) continue;
        const mv = [(l.A.v[0] + l.B.v[0]) / 2, (l.A.v[1] + l.B.v[1]) / 2, (l.A.v[2] + l.B.v[2]) / 2], ml = Math.hypot(...mv) || 1;
        const m = proj([mv[0] / ml * 1.18, mv[1] / ml * 1.18, mv[2] / ml * 1.18]);   // nerves arc a little above the surface
        const hl = hot.get(l.A.id) || hot.get(l.B.id);
        const col = hl ? hl.color : l.api ? '#ffc845' : l.A.col;
        c.strokeStyle = rgba(col, front ? (hl ? 0.85 : 0.4) : 0.1); c.lineWidth = (0.5 + Math.min(1.6, Math.log2(1 + l.w) * 0.25)) * (front ? 1 : 0.7);
        c.beginPath(); c.moveTo(a[0], a[1]); c.quadraticCurveTo(m[0], m[1], b[0], b[1]); c.stroke();
        if (front && !REDUCED) {
          const u = (t * (hl ? 0.9 : 0.35) + l.seed) % 1, iu = 1 - u;
          c.fillStyle = hl ? '#ffffff' : 'rgba(230,250,255,.9)';
          c.beginPath(); c.arc(iu * iu * a[0] + 2 * iu * u * m[0] + u * u * b[0], iu * iu * a[1] + 2 * iu * u * m[1] + u * u * b[1], hl ? 1.6 : 1.1, 0, Math.PI * 2); c.fill();
        }
      }
    };
    const neurons = (front) => {
      for (const n of L.nodes) {
        const p = pos.get(n.id);
        if ((p[2] >= 0) !== front) continue;
        const h = hot.get(n.id), col = h ? h.color : n.col, r = n.size * s * (0.75 + 0.25 * (p[2] + 1) / 2);
        if (h) {
          const ph = REDUCED ? 0.5 : (t * 1.3) % 1;
          c.strokeStyle = rgba(col, 0.9 * (1 - ph)); c.lineWidth = 1.2; c.beginPath(); c.arc(p[0], p[1], r + 2 + ph * 9, 0, Math.PI * 2); c.stroke();
          const g = c.createRadialGradient(p[0], p[1], 0, p[0], p[1], r * 4);
          g.addColorStop(0, rgba(col, 0.6)); g.addColorStop(1, rgba(col, 0));
          c.fillStyle = g; c.beginPath(); c.arc(p[0], p[1], r * 4, 0, Math.PI * 2); c.fill();
        }
        c.fillStyle = front ? col : rgba(col, 0.3);
        c.beginPath(); c.arc(p[0], p[1], r, 0, Math.PI * 2); c.fill();
        if (front) { c.fillStyle = 'rgba(255,255,255,.75)'; c.beginPath(); c.arc(p[0] - r * 0.3, p[1] - r * 0.3, r * 0.35, 0, Math.PI * 2); c.fill(); }
        const rc = !h && recent.get(n.id);
        if (rc && front) { c.strokeStyle = rgba(rc, 0.85); c.lineWidth = 0.9; c.beginPath(); c.arc(p[0], p[1], r + 2.2, 0, Math.PI * 2); c.stroke(); }
      }
    };
    orbit(false);
    const halo = c.createRadialGradient(sx, sy, R * 0.6, sx, sy, R * 1.6);
    halo.addColorStop(0, 'rgba(90,215,255,.22)'); halo.addColorStop(1, 'rgba(90,215,255,0)');
    c.fillStyle = halo; c.beginPath(); c.arc(sx, sy, R * 1.6, 0, Math.PI * 2); c.fill();
    wire(false); nerves(false); neurons(false);
    if (foundry()) {
      lightPool(c, sx, sy, R * 1.52, R * 1.52, '#00cfff', 0.72);
      c.save(); c.shadowColor = '#14cfff'; c.shadowBlur = 9;
      c.strokeStyle = '#a6ffff'; c.lineWidth = 3;
      c.beginPath(); c.arc(sx, sy, R, 0, Math.PI * 2); c.stroke(); c.restore();
    }
    // the glass of the sphere and a bright core: the heart of the system
    const body = c.createRadialGradient(sx - R * 0.35, sy - R * 0.4, R * 0.1, sx, sy, R);
    body.addColorStop(0, 'rgba(200,245,255,.22)'); body.addColorStop(0.6, 'rgba(60,170,230,.12)'); body.addColorStop(1, 'rgba(60,170,230,.28)');
    c.fillStyle = body; c.beginPath(); c.arc(sx, sy, R, 0, Math.PI * 2); c.fill();
    const core = c.createRadialGradient(sx, sy, 0, sx, sy, R * 0.45);
    const beat = REDUCED ? 0.5 : 0.5 + Math.sin(t * (focus.length ? 4 : 1.6)) * 0.5;
    core.addColorStop(0, `rgba(235,252,255,${0.35 + beat * 0.25})`); core.addColorStop(1, 'rgba(120,220,255,0)');
    c.fillStyle = core; c.beginPath(); c.arc(sx, sy, R * 0.45, 0, Math.PI * 2); c.fill();
    c.strokeStyle = 'rgba(140,235,255,.65)'; c.lineWidth = 1; c.beginPath(); c.arc(sx, sy, R, 0, Math.PI * 2); c.stroke();
    wire(true); nerves(true); neurons(true);
    // The idle globe has coastlines. A live code map owns the same space.
    if (foundry() && !L.nodes.length) {
      c.lineWidth = 2.4; c.strokeStyle = '#acffff';
      for (const outline of GLOBE_COASTS) ring(outline.map(proj), true);
    }
    orbit(true);
    if (!off.codemap && !REDUCED) {   // still scanning: a sweep band over the sphere
      const u = (t * 0.5) % 1, yy = sy - R + u * R * 2, half = Math.sqrt(Math.max(0, R * R - (yy - sy) ** 2));
      c.strokeStyle = 'rgba(180,245,255,.6)'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(sx - half, yy); c.lineTo(sx + half, yy); c.stroke();
    }
  }

  // a wide marble staircase filling a doorway between two levels (the item is already lifted to the doorway's half level,
  // so z0 is the corridor side and z1 the room side); drawn back to front, one tread at a time
  const GLOBE_COASTS = [
    [[-17, 15], [-8, 35], [12, 36], [31, 31], [44, 12], [51, 11], [40, -5], [31, -30], [18, -35], [10, -5], [8, 5], [-12, 5], [-17, 15]],
    [[-9, 36], [-5, 48], [10, 55], [20, 70], [42, 65], [72, 72], [110, 71], [165, 63], [145, 44], [120, 32], [109, 21], [103, 4], [90, 22], [77, 7], [67, 24], [48, 29], [38, 17], [34, 35], [12, 44], [-9, 36]],
    [[112, -22], [131, -12], [145, -15], [154, -28], [148, -38], [130, -32], [115, -35], [112, -22]],
    [[-167, 65], [-125, 70], [-90, 70], [-56, 53], [-80, 28], [-86, 17], [-76, 9], [-100, 18], [-122, 40], [-130, 55], [-167, 65]],
    [[-80, 9], [-63, 11], [-50, 1], [-35, -7], [-52, -30], [-68, -55], [-72, -22], [-80, 0], [-80, 9]],
  ].map((outline) => outline.map(([lon, lat]) => {
    const u = lon * Math.PI / 180, v = lat * Math.PI / 180;
    return [Math.sin(u) * Math.cos(v), Math.sin(v), Math.cos(u) * Math.cos(v)];
  }));

  function drawStairs(c, o) {
    const n = 4, x = o.x, w = o.w, hs = [];
    for (let j = 0; j < n; j++) hs.push(o.z0 + (o.z1 - o.z0) * (o.dir > 0 ? (j + 1) / n : (n - j) / n));
    const front = o.dir > 0 ? o.z1 : o.z0, side = o.side != null ? o.side : o.z1;   // the floor in front of the doorway row, and the room's floor beside the stair
    for (let j = 0; j < n; j++) {
      const h = hs[j], next = j < n - 1 ? hs[j + 1] : front, y0 = o.y + j / n, y1 = o.y + (j + 1) / n;
      if (h > next + 0.01) quad(c, [x, y1, next], [x + w, y1, next], [x + w, y1, h], [x, y1, h], '#d9ccb4', 'rgba(90,70,50,.3)', 0.8);   // a riser facing us
      if (h > side + 0.01) quad(c, [x + w, y0, side], [x + w, y1, side], [x + w, y1, h], [x + w, y0, h], '#c4b59c', 'rgba(90,70,50,.3)', 0.8);
      quad(c, [x, y0, h], [x + w, y0, h], [x + w, y1, h], [x, y1, h], '#f3ece0', 'rgba(90,70,50,.22)', 0.8);
      const p0 = P(x, y1, h), p1 = P(x + w, y1, h); c.strokeStyle = 'rgba(255,255,255,.7)'; c.lineWidth = 1; c.beginPath(); c.moveTo(p0[0], p0[1]); c.lineTo(p1[0], p1[1]); c.stroke();
    }
    // brass handrails on both sides
    const zb = o.dir > 0 ? o.z0 : o.z1, zf = o.dir > 0 ? o.z1 : o.z0;
    c.strokeStyle = GOLD; c.lineWidth = 1.6;
    for (const xx of [x + 0.06, x + w - 0.06]) {
      const p0 = P(xx, o.y, zb + 0.55), p1 = P(xx, o.y + 1, zf + 0.55); c.beginPath(); c.moveTo(p0[0], p0[1]); c.lineTo(p1[0], p1[1]); c.stroke();
      for (const [v, zz] of [[0, zb], [1, zf]]) { const q = P(xx, o.y + v, zz), r = P(xx, o.y + v, zz + 0.55); c.beginPath(); c.moveTo(q[0], q[1]); c.lineTo(r[0], r[1]); c.stroke(); }
    }
  }
  // the koi pond in the sunken atrium: stone rim, clear water, lily pads, koi circling
  function drawPond(c, o, t) {
    const cx = o.x + o.w / 2, cy = o.y + o.d / 2, rx = o.w / 2 - 0.12, ry = o.d / 2 - 0.1;
    const ring = (k, z) => { const a = []; for (let i = 0; i < 28; i++) { const q = (i / 28) * Math.PI * 2; a.push(P(cx + Math.cos(q) * rx * k, cy + Math.sin(q) * ry * k, z)); } return a; };
    poly(c, ring(1.08, 0.02), '#cfc3ab', 'rgba(90,70,50,.35)', 1);
    for (let i = 0; i < 16; i++) { const q = (i / 16) * Math.PI * 2, [sx, sy] = P(cx + Math.cos(q) * rx * 1.04, cy + Math.sin(q) * ry * 1.04, 0.1); c.fillStyle = i % 2 ? '#e6dccb' : '#d6cab4'; c.beginPath(); c.ellipse(sx, sy, 6, 3.4, 0, 0, Math.PI * 2); c.fill(); }
    const water = ring(0.92, 0.06), [wx, wy] = P(cx, cy, 0.06);
    const g = c.createRadialGradient(wx, wy, 2, wx, wy, rx * HX * 1.5); g.addColorStop(0, '#5fc6e8'); g.addColorStop(1, '#2a7fae');
    poly(c, water, g, 'rgba(255,255,255,.7)', 1.2);
    c.save(); c.beginPath(); water.forEach(([px, py], i) => (i ? c.lineTo(px, py) : c.moveTo(px, py))); c.closePath(); c.clip();
    for (const [col, ph, sp, k] of [['#ff7a3a', 0, 0.35, 0.55], ['#ffffff', 2.1, 0.28, 0.7], ['#ffb347', 4.0, 0.42, 0.4]]) {
      const q = t * sp + ph, [fx, fy] = P(cx + Math.cos(q) * rx * k, cy + Math.sin(q) * ry * k, 0.06);
      const [nx, ny] = P(cx + Math.cos(q + 0.25) * rx * k, cy + Math.sin(q + 0.25) * ry * k, 0.06), ang = Math.atan2(ny - fy, nx - fx);
      c.fillStyle = col; c.beginPath(); c.ellipse(fx, fy, 5, 2.2, ang, 0, Math.PI * 2); c.fill();
      c.beginPath(); c.moveTo(fx - Math.cos(ang) * 4, fy - Math.sin(ang) * 4); c.lineTo(fx - Math.cos(ang) * 8 - Math.sin(ang) * 2.5, fy - Math.sin(ang) * 8 + Math.cos(ang) * 2.5); c.lineTo(fx - Math.cos(ang) * 8 + Math.sin(ang) * 2.5, fy - Math.sin(ang) * 8 - Math.cos(ang) * 2.5); c.fill();
      if (col === '#ffffff') { c.fillStyle = '#ff5a3a'; c.beginPath(); c.arc(fx + Math.cos(ang) * 1.5, fy + Math.sin(ang) * 1.5, 1.4, 0, Math.PI * 2); c.fill(); }
    }
    c.strokeStyle = 'rgba(255,255,255,.35)'; c.lineWidth = 0.8;
    for (let i = 0; i < 3; i++) { const ph = (t * 0.4 + i / 3) % 1, [rx0, ry0] = P(cx - 0.4 + i * 0.4, cy + 0.1 - i * 0.2, 0.06); c.globalAlpha = 1 - ph; c.beginPath(); c.ellipse(rx0, ry0, 3 + ph * 12, (3 + ph * 12) / 2, 0, 0, Math.PI * 2); c.stroke(); }
    c.globalAlpha = 1; c.restore();
    for (const [u, v, r] of [[-0.55, -0.2, 5], [0.7, 0.25, 4], [0.2, -0.4, 3.4]]) { const [px, py] = P(cx + u, cy + v, 0.07); c.fillStyle = '#4caf6e'; c.beginPath(); c.ellipse(px, py, r, r / 2, 0, 0.3, Math.PI * 2); c.lineTo(px, py); c.fill(); if (r > 4) { c.fillStyle = '#ffc0d4'; c.beginPath(); c.arc(px + 1, py - 1.5, 1.8, 0, Math.PI * 2); c.fill(); } }
  }
  function drawObject(c, o, ctx) {
    const t = ctx.t;
    const off = ctx.office;
    switch (o.type) {
      case 'desk': floorShadow(c, o.x + 0.05, o.y + 0.12, 1.9, 0.8); return drawDesk(c, o, off.agents.get(o.owner), t, ctx.dark);
      case 'chair': return drawChair(c, o, true);
      case 'plant': return drawPlant(c, o.x + 0.5, o.y + 0.5, o.v || 0, t);
      case 'tholosfloor': return drawTholosFloor(c, o);
      case 'stairs': return drawStairs(c, o);
      case 'pond': return drawPond(c, o, t);
      case 'newsboard': return drawNewsBoard(c, o, ctx);
      case 'column': floorShadow(c, o.x + 0.22, o.y + 0.22, 0.56, 0.56, 0.1); return o.big ? drawColumn(c, o.x + 0.5, o.y + 0.5, 0, 3.3, 0.24, { ivy: o.ivy }) : drawColumn(c, o.x + 0.5, o.y + 0.5, 0, 2.75, 0.17, { ivy: o.ivy });
      case 'statue': return drawStatue(c, o);
      case 'amphora': return drawAmphora(c, o);
      case 'brazier': return drawBrazier(c, o, ctx.dark);
      case 'colossus': return drawColossus(c, o);
      case 'altar': return drawAltar(c, o);
      case 'bigtree': return drawBigTree(c, o);
      case 'xmastree': return drawXmasTree(c, o, ctx.dark);
      case 'gifts': return drawGifts(c, o);
      case 'balloons': return drawBalloons(c, o);
      case 'redlantern': return drawRedLantern(c, o, ctx.dark);
      case 'mandarin': return drawMandarin(c, o);
      case 'oong': return drawOong(c, o);
      case 'pumpkin': return drawPumpkin(c, o, ctx.dark);
      case 'krathong': return drawKrathong(c, o, ctx.dark);
      case 'lightpanel': return drawLightPanel(c, o, !!off.lightsOff);
      case 'bench': return drawBench(c, o);
      case 'speaker': return drawSpeaker(c, o, t, off.music);
      case 'trash': {
        floorEllipse(c, o.x + 0.55, o.y + 0.55, 0.26, 'rgba(30,22,16,.1)', 0.002, 0.9);
        cyl(c, o.x + 0.5, o.y + 0.5, 0, 0.2, 0.5, '#59606e', '#2f343e');
        cyl(c, o.x + 0.5, o.y + 0.5, 0.3, 0.203, 0.06, '#3fae6a', '#3fae6a', null);
        cyl(c, o.x + 0.5, o.y + 0.5, 0.5, 0.215, 0.04, '#7a8291', '#8e96a5');
        const [lx, ly] = P(o.x + 0.5, o.y + 0.5, 0.56);
        c.fillStyle = '#2f343e'; c.beginPath(); c.ellipse(lx, ly, 4, 1.8, 0, 0, Math.PI * 2); c.fill();
        return;
      }
      case 'shelf': {
        floorShadow(c, o.x + 0.05, o.y + 0.15, o.w - 0.1, 0.7);
        box(c, o.x + 0.05, o.y + 0.15, 0, o.w - 0.1, 0.7, 1.9, { base: '#3a3f4b', top: '#4a5060', south: '#333844', east: '#2a2e38' });
        const F = southFace(o.x + 0.05, o.y + 0.85, 0, o.w - 0.1, 1.9);
        const cols = ['#ff7a6b', '#ffd166', '#6fd3b8', '#5aa8ff', '#b18cff', '#f4f1de', '#3d405b'];
        for (let s = 0; s < 3; s++) {
          faceRect(c, F, 0.04, 0.08 + s * 0.31, 0.92, 0.025, '#c9a074');
          let u = 0.06;
          for (let i = 0; u < 0.9; i++) {
            const bw = 0.05 + (hash(o.x + s * 17 + i) % 3) * 0.02;
            const bh = 0.17 + (hash(o.y + s * 7 + i) % 4) * 0.025;
            faceRect(c, F, u, 0.1 + s * 0.31, bw, bh, cols[hash(`${o.x}${s}${i}`) % cols.length], 'rgba(40,30,50,.3)');
            u += bw + 0.01 + (i % 5 === 4 ? 0.06 : 0);
          }
        }
        return;
      }
      case 'rack': {
        box(c, o.x + 0.12, o.y + 0.15, 0, 0.76, 0.7, 2, { base: '#2c3142', top: '#3b4157' });
        const F = southFace(o.x + 0.12, o.y + 0.85, 0, 0.76, 2);
        for (let i = 0; i < 7; i++) {
          faceRect(c, F, 0.08, 0.08 + i * 0.12, 0.84, 0.09, '#1c2030');
          const on = (hash(`${o.x}${i}${Math.floor(t * (1.5 + i * 0.3))}`) % 3) > 0;
          faceRect(c, F, 0.14, 0.11 + i * 0.12, 0.05, 0.03, on ? '#43e08a' : '#1f4a33');
          faceRect(c, F, 0.24, 0.11 + i * 0.12, 0.05, 0.03, Math.floor(t * 3 + i) % 4 ? '#4fb3ff' : '#1d3550');
        }
        return;
      }
      case 'cabinet':
        floorShadow(c, o.x + 0.15, o.y + 0.2, 0.7, 0.6);
        box(c, o.x + 0.15, o.y + 0.2, 0, 0.7, 0.6, 1.2, { base: '#4a4f5c', top: '#c9a074', south: '#444955', east: '#363a45' });
        for (let i = 0; i < 3; i++) { faceRect(c, southFace(o.x + 0.15, o.y + 0.8, 0, 0.7, 1.2), 0.04, 0.02 + i * 0.32, 0.92, 0.008, 'rgba(0,0,0,.35)'); faceRect(c, southFace(o.x + 0.15, o.y + 0.8, 0, 0.7, 1.2), 0.35, 0.2 + i * 0.32, 0.3, 0.035, '#b8bfcc'); }
        return;
      case 'whiteboard':
      case 'kanban': {
        const bx = o.x + 0.1, by = o.y + 0.45;
        for (const lx of [0.1, 0.7]) box(c, bx + lx, by - 0.05, 0, 0.06, 0.1, 1.2, { base: '#6d7387' });
        box(c, bx, by, 0.55, 0.8, 0.05, 0.95, { base: '#f7f8fb', south: '#ffffff', east: '#c9cede' });
        const F = southFace(bx, by + 0.05, 0.55, 0.8, 0.95);
        if (o.type === 'kanban') {
          const st = off.stats || {};
          [['todo', '#ffd166'], ['doing', '#6cc8ff'], ['done', '#7ee0a5']].forEach(([key, col], i) => {
            const n = Math.min(6, (st[key] || 0) + (key === 'doing' ? st.review || 0 : 0) + (key === 'todo' ? st.blocked || 0 : 0));
            for (let j = 0; j < n; j++) faceRect(c, F, 0.06 + i * 0.32 + (j % 2) * 0.13, 0.62 - Math.floor(j / 2) * 0.2, 0.11, 0.15, col, 'rgba(0,0,0,.15)');
            faceRect(c, F, 0.06 + i * 0.32, 0.86, 0.24, 0.04, '#3d4766');
          });
        } else {
          faceRect(c, F, 0.1, 0.72, 0.5, 0.04, '#5a7ce0'); faceRect(c, F, 0.1, 0.6, 0.35, 0.04, '#5a7ce0');
          faceRect(c, F, 0.55, 0.2, 0.3, 0.28, null, '#ff6b6b'); faceRect(c, F, 0.12, 0.25, 0.3, 0.04, '#3d4766');
        }
        return;
      }
      case 'mtable': {
        floorShadow(c, o.x + 0.1, o.y + 0.15, o.w - 0.2, o.d - 0.3, 0.11);
        box(c, o.x + 0.45, o.y + 0.45, 0, o.w - 0.9, o.d - 0.9, 0.7, { base: '#2a2d35', top: '#2a2d35', south: '#30333c', east: '#24272e' });
        box(c, o.x + 0.1, o.y + 0.15, 0.7, o.w - 0.2, o.d - 0.3, 0.08, { base: '#4a2f1f', top: '#5b3a26', south: '#432a1b', east: '#3a2417', hi: 'rgba(255,225,190,.35)' });
        // gloss: the room's lights reflected in the lacquered top
        quad(c, [o.x + 0.5, o.y + 0.2, 0.781], [o.x + 1.4, o.y + 0.2, 0.781], [o.x + 0.9, o.y + o.d - 0.2, 0.781], [o.x + 0.2, o.y + o.d - 0.2, 0.781], 'rgba(255,240,220,.12)', null);
        quad(c, [o.x + o.w - 2.2, o.y + 0.2, 0.781], [o.x + o.w - 1.6, o.y + 0.2, 0.781], [o.x + o.w - 2.0, o.y + o.d - 0.2, 0.781], [o.x + o.w - 2.5, o.y + o.d - 0.2, 0.781], 'rgba(255,240,220,.08)', null);
        // a vase of flowers in the middle
        { const vx = o.x + o.w / 2, vy = o.y + o.d / 2;
          cyl(c, vx, vy, 0.78, 0.07, 0.16, '#f4f1ea', '#d9d2c4');
          const [fx, fy] = P(vx, vy, 0.95);
          c.fillStyle = '#3f8f57';
          for (let i = 0; i < 5; i++) { c.beginPath(); c.ellipse(fx - 6 + i * 3, fy - 3, 2, 5, -0.6 + i * 0.3, 0, Math.PI * 2); c.fill(); }
          for (const [dx, dy, col] of [[-5, -8, '#ffcf4a'], [0, -10, '#ff8fa3'], [5, -7, '#ffcf4a'], [-2, -5, '#ffffff']]) { c.beginPath(); c.arc(fx + dx, fy + dy, 2.4, 0, Math.PI * 2); c.fillStyle = col; c.fill(); } }
        for (let i = 0; i < o.w - 1; i++) {
          const lx = o.x + 0.6 + i;
          if (i === Math.floor((o.w - 1) / 2)) continue;   // the vase sits there
          box(c, lx, o.y + 0.3, 0.78, 0.35, 0.25, 0.015, { base: '#c8ccd6', hi: false });
          box(c, lx + 0.1, o.y + o.d - 0.7, 0.78, 0.3, 0.22, 0.015, { base: '#f4f1e8', hi: false });
        }
        const live = off.meeting && off.meeting.status === 'live';
        if (live) cyl(c, o.x + o.w / 2, o.y + o.d / 2, 0.78, 0.18, 0.08, '#2d3348', '#4fb3ff');
        return;
      }
      case 'screen': {
        const bx = o.x + 0.15, by = o.y + 0.5;
        box(c, bx + 0.8, by - 0.05, 0, 0.12, 0.12, 0.9, { base: '#3b4157' });
        box(c, bx + 0.4, by - 0.25, 0, 0.9, 0.5, 0.05, { base: '#3b4157' });
        box(c, bx, by, 0.85, 1.7, 0.06, 1.0, { base: '#1d2131' });
        const F = southFace(bx, by + 0.06, 0.85, 1.7, 1.0);
        const live = off.meeting && off.meeting.status === 'live';
        const ci = off.calInfo || {};
        faceRect(c, F, 0.04, 0.06, 0.92, 0.88, live ? '#16305a' : ci.now ? '#3a1622' : ci.next ? '#14243f' : '#252b40');
        if (live) {
          faceText(c, F, [
            { text: '● ประชุมทีม', y: 46, size: 26, color: Math.floor(t * 2) % 2 ? '#ff5a5f' : '#ff9aa0' },
            { text: clip(off.meeting.title, 16), y: 96, size: 34, color: '#ffffff' },
          ]);
        } else if (ci.now) {
          faceText(c, F, [
            { text: '● กำลังประชุม', y: 46, size: 26, color: '#ff8a93' },
            { text: clip(ci.now.title, 16), y: 96, size: 34, color: '#ffffff' },
            { text: 'ถึง ' + new Date(ci.now.end).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }), y: 140, size: 24, color: '#c8d2e6' },
          ]);
        } else if (ci.next) {
          const d = new Date(ci.next.start);
          const today = new Date().toDateString() === d.toDateString();
          faceText(c, F, [
            { text: '📅 นัดถัดไป', y: 46, size: 26, color: '#ffc845' },
            { text: (today ? '' : d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short' }) + ' ') + d.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }), y: 92, size: 34, color: '#ffffff' },
            { text: clip(ci.next.title, 18), y: 136, size: 28, color: '#dfe7f7' },
          ]);
        } else faceRect(c, F, 0.08, 0.7, 0.2, 0.05, 'rgba(255,255,255,.15)');
        return;
      }
      case 'bossdesk': {
        const x = o.x, y = o.y;
        floorShadow(c, x + 0.02, y + 0.1, 1.96, 0.84, 0.11);
        box(c, x + 0.1, y + 0.18, 0, 1.8, 0.68, 0.72, { base: '#3e2a1d', top: '#4a3223', south: '#45301f', east: '#33221a' });
        box(c, x + 0.02, y + 0.1, 0.72, 1.96, 0.84, 0.08, { base: '#4a2f1f', top: '#5b3a26', south: '#432a1b', east: '#3a2417', hi: 'rgba(255,225,190,.35)' });
        quad(c, [x + 0.3, y + 0.12, 0.801], [x + 0.75, y + 0.12, 0.801], [x + 0.5, y + 0.92, 0.801], [x + 0.1, y + 0.92, 0.801], 'rgba(255,240,220,.1)', null);
        faceRect(c, southFace(x + 0.1, y + 0.86, 0, 1.8, 0.72), 0.06, 0.2, 0.88, 0.5, null, 'rgba(255,220,170,.18)');
        // monitor
        box(c, x + 1.32, y + 0.32, 0.8, 0.1, 0.1, 0.14, { base: '#3a4054' });
        box(c, x + 0.98, y + 0.3, 0.94, 0.78, 0.05, 0.46, { base: '#1d2131' });
        const MF = southFace(x + 0.98, y + 0.35, 0.94, 0.78, 0.46);
        const rv = off.review || {};
        faceRect(c, MF, 0.04, 0.07, 0.92, 0.86, rv.review ? '#1d2f52' : '#232b44', null);
        faceText(c, MF, [{ text: rv.review ? `รอตรวจ ${rv.review}` : 'ไม่มีงานค้าง', y: 104, size: rv.review ? 46 : 36, color: rv.review ? '#ffc845' : '#8fa0c4', align: 'center' }]);
        // in-tray: one folder per ticket waiting for you
        box(c, x + 0.16, y + 0.24, 0.8, 0.62, 0.5, 0.05, { base: '#2f3445', top: '#454c63' });
        const n = Math.min(10, rv.review | 0);
        for (let i = 0; i < n; i++) {
          const jx = ((hash('f' + i) % 7) - 3) * 0.012, jy = ((hash('g' + i) % 5) - 2) * 0.012;
          box(c, x + 0.2 + jx, y + 0.28 + jy, 0.85 + i * 0.045, 0.54, 0.42, 0.04, { base: ['#f2c14e', '#e9edf3', '#9bd1ff', '#f6a6b2'][i % 4] });
        }
        if (rv.blocked) { const [fx, fy] = P(x + 0.2, y + 0.28, 0.9 + n * 0.045); c.fillStyle = '#ff5a6a'; c.fillRect(fx - 1, fy - 14, 2, 14); c.beginPath(); c.moveTo(fx + 1, fy - 14); c.lineTo(fx + 10, fy - 11); c.lineTo(fx + 1, fy - 8); c.fill(); }
        // name plate
        box(c, x + 0.62, y + 0.74, 0.8, 0.34, 0.08, 0.07, { base: '#d9b25a', top: '#f2cf7a' });
        return;
      }
      case 'costboard': {
        const bx = o.x + 0.15, by = o.y + 0.5;
        for (const lx of [0.2, 1.45]) box(c, bx + lx, by - 0.05, 0, 0.07, 0.1, 0.95, { base: '#6d7387' });
        box(c, bx, by, 0.85, 1.7, 0.06, 1.05, { base: '#1d2131' });
        const F = southFace(bx, by + 0.06, 0.85, 1.7, 1.05);
        faceRect(c, F, 0.03, 0.05, 0.94, 0.9, '#121c33');
        const u = off.usage || { total: 0, per: [] };
        faceText(c, F, [
          { text: 'ใช้วันนี้', y: 34, size: 22, color: '#8fa0c4' },
          { text: '$' + u.total.toFixed(2), y: 34, size: 26, color: '#ffc845', x: 150 },
        ]);
        const per = u.per.slice(0, 7);
        const max = Math.max(0.0001, ...per.map((p) => p.cost));
        const bw = 0.84 / Math.max(5, per.length);
        per.forEach((p, i) => {
          const h = Math.max(0.02, (p.cost / max) * 0.38);
          faceRect(c, F, 0.08 + i * bw, 0.18, bw * 0.7, h, p.color);
        });
        faceRect(c, F, 0.06, 0.16, 0.88, 0.012, 'rgba(255,255,255,.3)');
        const lim = off.limits && off.limits.ok && off.limits.items[0];
        if (lim) {
          const left = 100 - lim.pct;
          faceText(c, F, [{ text: `โควตาเหลือ ${Math.round(left)}%`, y: 64, size: 19, color: left < 20 ? '#ff8a93' : left < 40 ? '#ffc845' : '#7ee0a5' }]);
        }
        return;
      }
      case 'aiboard': {   // never changes (a static item): the rule board's face with its sections in colour
        const bx = o.x + 0.15, by = o.y + 0.5;
        for (const lx of [0.2, 1.45]) box(c, bx + lx, by - 0.05, 0, 0.07, 0.1, 1.05, { base: '#b08a3e' });
        box(c, bx, by, 0.85, 1.7, 0.07, 1.15, { base: '#24304f', south: '#2a375a', east: '#1a2440' });
        const F = southFace(bx, by + 0.07, 0.85, 1.7, 1.15);
        faceRect(c, F, 0.03, 0.04, 0.94, 0.92, '#0f1730');
        faceRect(c, F, 0.03, 0.80, 0.94, 0.16, '#3a2f12');
        const rows = [['#7aa7ff', 'แชท · แคช 1 ชม.'], ['#ffc845', 'งาน · แผน · QA'], ['#c48bff', 'ส่วนเสริม · Sonnet'], ['#5fd6b4', 'ฟรี: ค้นหา standup']];
        rows.forEach(([col], i) => faceRect(c, F, 0.07, 0.64 - i * 0.17, 0.035, 0.1, col));
        faceText(c, F, [
          { text: 'กฎ AI · ค่าใช้จ่าย', y: 30, size: 21, color: '#ffd36e' },
          ...rows.map(([col, text], i) => ({ text, y: 66 + i * 29, size: 17, color: '#dfe6ff', x: 40 })),
        ], 190);
        return;
      }
      case 'wallcal': {
        const bx = o.x + 0.12, by = o.y + 0.45;
        for (const lx of [0.12, 0.66]) box(c, bx + lx, by - 0.05, 0, 0.06, 0.1, 0.8, { base: '#6d7387' });
        box(c, bx, by, 0.75, 0.78, 0.05, 1.05, { base: '#f7f8fb', south: '#ffffff', east: '#c9cede' });
        const F = southFace(bx, by + 0.05, 0.75, 0.78, 1.05);
        faceRect(c, F, 0, 0.78, 1, 0.22, '#e2495b');
        const d = new Date();
        const ci = off.calInfo || {};
        const ev = ci.now || ci.next;
        const lines = [
          { text: d.toLocaleDateString('th-TH', { month: 'short' }), y: 30, size: 26, color: '#ffffff', align: 'center' },
          { text: String(d.getDate()), y: 104, size: 64, color: '#2b3142', align: 'center' },
        ];
        if (ev) lines.push({ text: (ci.now ? '● ' : '') + new Date(ev.start).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }), y: 146, size: 30, color: ci.now ? '#e2495b' : '#4f6fd0', align: 'center' });
        faceText(c, F, lines);
        return;
      }
      case 'citower': {
        const ci = off.ci || {};
        const st = ci.status || 'none';
        box(c, o.x + 0.3, o.y + 0.3, 0, 0.4, 0.4, 1.45, { base: '#2c3142', top: '#3b4157' });
        const F = southFace(o.x + 0.3, o.y + 0.7, 0, 0.4, 1.45);
        faceRect(c, F, 0.1, 0.5, 0.8, 0.3, '#0e1424');
        const label = { pass: 'PASS', fail: 'FAIL', running: 'TEST', idle: '—', none: '—' }[st] || '—';
        const col = { pass: '#4ee08f', fail: '#ff5a6a', running: '#ffc845' }[st] || '#6d7790';
        faceText(c, F, [{ text: label, y: 116, size: 40, color: col, align: 'center' }]);
        cyl(c, o.x + 0.5, o.y + 0.5, 1.45, 0.06, 0.12, '#3b4157', '#4a5170');
        const blink = st === 'running' && Math.floor(t * 2) % 2;
        [['pass', '#3ad27d', '#1d4a33'], ['running', '#ffc845', '#5a4a1d'], ['fail', '#ff4d5e', '#5a1d26']].forEach(([key, on, dim], i) => {
          const lit = st === key && (key !== 'running' || blink);
          cyl(c, o.x + 0.5, o.y + 0.5, 1.57 + i * 0.22, 0.15, 0.2, lit ? on : dim, lit ? shade(on, 0.35) : shade(dim, 0.15));
        });
        cyl(c, o.x + 0.5, o.y + 0.5, 2.23, 0.15, 0.04, '#3b4157', '#4a5170');
        return;
      }
      case 'sign': {
        const y = o.line, x0 = o.dx, x1 = o.dx + o.dw;
        // a Greek portico: two slim Ionic columns under a marble lintel with a gold band
        drawColumn(c, x0, y, 0, 1.95, 0.07);
        drawColumn(c, x1, y, 0, 1.95, 0.07);
        box(c, x0 - 0.12, y - 0.1, 1.95, o.dw + 0.24, 0.2, 0.1, MARBLE);
        quad(c, [x0 - 0.12, y + 0.1, 1.99], [x1 + 0.12, y + 0.1, 1.99], [x1 + 0.12, y + 0.1, 2.02], [x0 - 0.12, y + 0.1, 2.02], GOLD, null);
        if (hash(`door${x0},${y}`) % 2 === 0) {
          const rnd = seeded(`door-ivy${x0},${y}`), px = rnd() < 0.5 ? x0 : x1;
          for (const seg of spiralPts(px, y, 0.08, 0, 1.95, 2)) vine(c, seg, rnd, { flowers: 0.08 });
          const F = (u, z) => P(u, y + 0.1, z);
          vine(c, swagPts(F, x0, x1, 2.0, 0.12), rnd, { flowers: 0.1 });
          vine(c, strandPts(F, x0 + (x1 - x0) * (0.3 + rnd() * 0.4), 1.95, 0.3 + rnd() * 0.35, rnd), rnd);
        }
        if (o.text) {
          box(c, x0 + 0.12, y - 0.03, 2.05, o.dw - 0.24, 0.06, 0.42, { base: '#15223f', south: '#192a4d', top: '#2a3a63' });
          const F = southFace(x0 + 0.12, y + 0.03, 2.05, o.dw - 0.24, 0.42);
          faceRect(c, F, 0, 0, 1, 0.1, o.color || '#ffc845');
          faceText(c, F, [{ text: o.text, y: 66, size: 48, color: '#ffffff', align: 'center' }], 100);
        }
        return;
      }
      case 'pendant': {
        const x = o.cx, y = o.cy;
        const [bx, by] = P(x, y, 3.3), [, ty] = P(x, y, o.low ? 1.98 : 2.86);
        c.strokeStyle = '#2b2f40'; c.lineWidth = 1;
        c.beginPath(); c.moveTo(bx, by); c.lineTo(bx, ty); c.stroke();
        const [, sb] = P(x, y, o.low ? 1.72 : 2.6);
        const rt = 4, rb = 13;
        c.beginPath();
        c.moveTo(bx - rt, ty); c.lineTo(bx + rt, ty); c.lineTo(bx + rb, sb); c.lineTo(bx - rb, sb); c.closePath();
        c.fillStyle = o.shade || '#ffc845'; c.fill(); c.strokeStyle = LINE; c.stroke();
        c.fillStyle = 'rgba(0,0,0,.18)'; c.beginPath(); c.moveTo(bx, ty); c.lineTo(bx + rt, ty); c.lineTo(bx + rb, sb); c.lineTo(bx + 3, sb); c.closePath(); c.fill();
        c.beginPath(); c.ellipse(bx, sb, rb, 4, 0, 0, Math.PI * 2); c.fillStyle = ctx.dark > 0.3 ? '#fff6d6' : '#f3e6c2'; c.fill(); c.strokeStyle = LINE; c.stroke();
        return;
      }
      case 'tv': {
        box(c, o.x + 0.1, o.y + 0.2, 0, o.w - 0.2, 0.6, 0.45, { base: '#6f4a33', top: '#8a6045' });
        box(c, o.x + 0.2, o.y + 0.45, 0.45, o.w - 0.4, 0.06, 0.95, { base: '#15182a' });
        const F = southFace(o.x + 0.2, o.y + 0.51, 0.45, o.w - 0.4, 0.95);
        const g = Math.floor(t * 0.6) % 3;
        faceRect(c, F, 0.03, 0.05, 0.94, 0.9, ['#3b5bdb', '#7048e8', '#0ca678'][g]);
        faceRect(c, F, 0.08 + ((t * 0.15) % 0.7), 0.3, 0.14, 0.3, 'rgba(255,255,255,.55)');
        return;
      }
      case 'sofa': {
        floorShadow(c, o.x + 0.05, o.y + 0.1, o.w - 0.1, 0.85);
        const col = '#7a6a5c';
        box(c, o.x + 0.05, o.y + 0.1, 0, o.w - 0.1, 0.85, 0.35, { base: shade(col, -0.1) });
        box(c, o.x + 0.2, o.y + 0.1, 0.35, o.w - 0.4, 0.62, 0.12, { base: shade(col, 0.15), top: shade(col, 0.25) });
        box(c, o.x + 0.05, o.y + 0.7, 0.35, o.w - 0.1, 0.25, 0.55, { base: col, top: shade(col, 0.2) });
        box(c, o.x + 0.05, o.y + 0.1, 0.35, 0.18, 0.62, 0.3, { base: shade(col, 0.05) });
        box(c, o.x + o.w - 0.23, o.y + 0.1, 0.35, 0.18, 0.62, 0.3, { base: shade(col, 0.05) });
        return;
      }
      case 'beanbag': {
        const [cx, cy] = P(o.x + 0.5, o.y + 0.5, 0);
        c.fillStyle = 'rgba(30,20,40,.18)'; c.beginPath(); c.ellipse(cx, cy + 3, 22, 10, 0, 0, Math.PI * 2); c.fill();
        c.beginPath(); c.moveTo(cx - 20, cy); c.bezierCurveTo(cx - 22, cy - 22, cx + 22, cy - 26, cx + 20, cy);
        c.bezierCurveTo(cx + 16, cy + 9, cx - 16, cy + 9, cx - 20, cy); c.closePath();
        c.fillStyle = o.color; c.fill(); c.strokeStyle = LINE; c.stroke();
        c.fillStyle = 'rgba(255,255,255,.25)'; c.beginPath(); c.ellipse(cx - 6, cy - 12, 7, 3, -0.3, 0, Math.PI * 2); c.fill();
        return;
      }
      case 'rug': {
        if (o.tone === 'temple') {
          quad(c, [o.x + 0.12, o.y, 0.01], [o.x + o.w - 0.12, o.y, 0.01], [o.x + o.w - 0.12, o.y + o.d, 0.01], [o.x + 0.12, o.y + o.d, 0.01], '#9e2a2b', 'rgba(60,10,10,.35)');
          for (const e of [0.22, o.w - 0.22]) quad(c, [o.x + e - 0.04, o.y, 0.011], [o.x + e + 0.04, o.y, 0.011], [o.x + e + 0.04, o.y + o.d, 0.011], [o.x + e - 0.04, o.y + o.d, 0.011], GOLD, null);
          return;
        }
        if (o.tone === 'home') {
          quad(c, [o.x + 0.15, o.y + 0.15, 0.01], [o.x + o.w - 0.15, o.y + 0.15, 0.01], [o.x + o.w - 0.15, o.y + o.d - 0.15, 0.01], [o.x + 0.15, o.y + o.d - 0.15, 0.01], '#c9764a', 'rgba(90,40,20,.35)');
          quad(c, [o.x + 0.35, o.y + 0.35, 0.011], [o.x + o.w - 0.35, o.y + 0.35, 0.011], [o.x + o.w - 0.35, o.y + o.d - 0.35, 0.011], [o.x + 0.35, o.y + o.d - 0.35, 0.011], '#f1e2c8', null);
          quad(c, [o.x + 0.55, o.y + 0.55, 0.012], [o.x + o.w - 0.55, o.y + 0.55, 0.012], [o.x + o.w - 0.55, o.y + o.d - 0.55, 0.012], [o.x + 0.55, o.y + o.d - 0.55, 0.012], null, 'rgba(47,111,179,.7)', 2);
          return;
        }
        if (o.tone === 'relax') {
          quad(c, [o.x + 0.1, o.y + 0.1, 0.01], [o.x + o.w - 0.1, o.y + 0.1, 0.01], [o.x + o.w - 0.1, o.y + o.d - 0.1, 0.01], [o.x + 0.1, o.y + o.d - 0.1, 0.01], '#5a4f73', 'rgba(30,20,50,.35)');
          quad(c, [o.x + 0.35, o.y + 0.35, 0.01], [o.x + o.w - 0.35, o.y + 0.35, 0.01], [o.x + o.w - 0.35, o.y + o.d - 0.35, 0.01], [o.x + 0.35, o.y + o.d - 0.35, 0.01], null, 'rgba(214,196,255,.35)', 1.5);
          return;
        }
        quad(c, [o.x + 0.1, o.y + 0.1, 0.01], [o.x + o.w - 0.1, o.y + 0.1, 0.01], [o.x + o.w - 0.1, o.y + o.d - 0.1, 0.01], [o.x + 0.1, o.y + o.d - 0.1, 0.01], '#e9d5b8', 'rgba(120,80,50,.3)');
        quad(c, [o.x + 0.4, o.y + 0.4, 0.01], [o.x + o.w - 0.4, o.y + 0.4, 0.01], [o.x + o.w - 0.4, o.y + o.d - 0.4, 0.01], [o.x + 0.4, o.y + o.d - 0.4, 0.01], null, 'rgba(180,90,60,.45)', 2);
        return;
      }
      case 'lamp': {
        cyl(c, o.x + 0.5, o.y + 0.5, 0, 0.18, 0.04, '#3b3550', '#4b4466');
        const [bx, by] = P(o.x + 0.5, o.y + 0.5, 0.04), [, ty] = P(o.x + 0.5, o.y + 0.5, 1.6);
        c.fillStyle = '#3b3550'; c.fillRect(bx - 1.2, ty, 2.4, by - ty);
        cyl(c, o.x + 0.5, o.y + 0.5, 1.55, 0.26, 0.35, ctx.dark > 0.3 ? '#ffe2a3' : '#f2e3c4', '#fff1cf');
        return;
      }
      case 'counter': {
        floorShadow(c, o.x + 0.05, o.y + 0.15, o.w - 0.1, 0.75);
        box(c, o.x + 0.05, o.y + 0.15, 0, o.w - 0.1, 0.75, 0.85, { base: '#f3f0ea', south: '#ece6dc', east: '#d3cbbd' });
        box(c, o.x, o.y + 0.1, 0.85, o.w, 0.85, 0.07, { base: '#e9e6e1', top: '#f4f2ef', south: '#d9d5cf', east: '#c9c4bd' });
        for (let i = 0; i < o.w; i++) faceRect(c, southFace(o.x + 0.05, o.y + 0.9, 0, o.w - 0.1, 0.85), i / o.w + 0.4 / o.w, 0.55, 0.2 / o.w, 0.04, '#9aa3b8');
        box(c, o.x + 0.3, o.y + 0.25, 0.92, 0.45, 0.45, 0.55, { base: '#2f3445', top: '#454c63' });
        faceRect(c, southFace(o.x + 0.3, o.y + 0.7, 0.92, 0.45, 0.55), 0.2, 0.55, 0.6, 0.25, '#1b1f2c');
        cyl(c, o.x + 0.52, o.y + 0.66, 0.92, 0.07, 0.12, '#ffffff', '#6b3e26');
        box(c, o.x + 1.4, o.y + 0.3, 0.92, 0.6, 0.4, 0.32, { base: '#d8dce6' });
        faceRect(c, southFace(o.x + 1.4, o.y + 0.7, 0.92, 0.6, 0.32), 0.1, 0.2, 0.55, 0.6, '#2b3142');
        cyl(c, o.x + 2.7, o.y + 0.5, 0.92, 0.15, 0.08, '#e9e2d6', '#f7f2ea');
        for (let i = 0; i < 3; i++) floorEllipse(c, o.x + 2.62 + i * 0.07, o.y + 0.47, 0.05, ['#ff7a6b', '#ffd166', '#6fd3b8'][i], 1.0);
        return;
      }
      case 'fridge': {
        floorShadow(c, o.x + 0.1, o.y + 0.15, 0.8, 0.75);
        box(c, o.x + 0.1, o.y + 0.15, 0, 0.8, 0.75, 2, { base: '#c9ced6', south: '#d9dde4', east: '#aab1bc', top: '#e4e7ec' });
        const F = southFace(o.x + 0.1, o.y + 0.9, 0, 0.8, 2);
        faceRect(c, F, 0.02, 0.62, 0.96, 0.01, '#aeb6c6');
        faceRect(c, F, 0.82, 0.68, 0.05, 0.2, '#8f98ab'); faceRect(c, F, 0.82, 0.35, 0.05, 0.2, '#8f98ab');
        faceRect(c, F, 0.2, 0.75, 0.12, 0.1, '#ffd166'); faceRect(c, F, 0.36, 0.78, 0.1, 0.1, '#ff7a6b');
        return;
      }
      case 'vending': {
        box(c, o.x + 0.1, o.y + 0.15, 0, 0.8, 0.75, 2, { base: '#e2495b', top: '#f0606f' });
        const F = southFace(o.x + 0.1, o.y + 0.9, 0, 0.8, 2);
        faceRect(c, F, 0.08, 0.3, 0.6, 0.62, ctx.dark > 0.3 ? '#bfefff' : '#d9f3ff');
        for (let r = 0; r < 4; r++) for (let i = 0; i < 3; i++) faceRect(c, F, 0.12 + i * 0.19, 0.34 + r * 0.14, 0.13, 0.08, ['#ffd166', '#6fd3b8', '#5aa8ff', '#ff7a6b'][(r + i) % 4]);
        faceRect(c, F, 0.74, 0.55, 0.16, 0.3, '#2b3142');
        faceRect(c, F, 0.1, 0.08, 0.58, 0.12, '#2b3142');
        return;
      }
      case 'cooler':
        box(c, o.x + 0.28, o.y + 0.3, 0, 0.44, 0.44, 1.05, { base: '#eef2f7', east: '#cdd5e2' });
        cyl(c, o.x + 0.5, o.y + 0.52, 1.05, 0.18, 0.45, 'rgba(110,190,240,.75)', 'rgba(170,220,250,.9)');
        faceRect(c, southFace(o.x + 0.28, o.y + 0.74, 0, 0.44, 1.05), 0.2, 0.7, 0.15, 0.08, '#4f8de0');
        faceRect(c, southFace(o.x + 0.28, o.y + 0.74, 0, 0.44, 1.05), 0.6, 0.7, 0.15, 0.08, '#e25b5b');
        return;
      case 'hightable':
        cyl(c, o.x + o.w / 2, o.y + 0.5, 0, 0.12, 1.0, '#3a4256', '#4a5470');
        box(c, o.x + 0.1, o.y + 0.15, 1.0, o.w - 0.2, 0.7, 0.06, { base: '#c08a5c', top: '#d9a574' });
        cyl(c, o.x + 0.6, o.y + 0.5, 1.06, 0.07, 0.12, '#ffffff', '#6b3e26');
        return;
      case 'stool': {
        cyl(c, o.cx, o.cy, 0, 0.05, 0.62, '#3a4256', '#3a4256');
        cyl(c, o.cx, o.cy, 0.62, 0.2, 0.08, '#2ec4b6', '#4fd8cb');
        return;
      }
      case 'cafebar': {
        const x = o.x, y = o.y, w = o.w;
        floorShadow(c, x + 0.05, y + 0.15, w - 0.1, 0.75, 0.12);
        box(c, x + 0.05, y + 0.15, 0, w - 0.1, 0.75, 0.9, { base: '#5a3a28', south: '#5e3d2a', east: '#47301f', top: '#6b4630' });
        const F = southFace(x + 0.05, y + 0.9, 0, w - 0.1, 0.9);
        for (let i = 1; i < w * 3; i++) faceRect(c, F, i / (w * 3) - 0.003, 0.08, 0.006, 0.8, 'rgba(0,0,0,.2)');
        faceRect(c, F, 0.02, 0.12, 0.96, 0.03, '#c9a24a');
        box(c, x, y + 0.1, 0.9, w, 0.85, 0.07, { base: '#ebe7e1', top: '#f6f4f0', south: '#dcd7cf', east: '#cbc5bb' });
        // espresso machine
        box(c, x + 0.2, y + 0.25, 0.97, 0.8, 0.5, 0.5, { base: '#c9ced8', top: '#e3e7ee', south: '#d7dce5', east: '#a9b0bd' });
        const M = southFace(x + 0.2, y + 0.75, 0.97, 0.8, 0.5);
        faceRect(c, M, 0.08, 0.6, 0.84, 0.22, '#2b3142');
        faceRect(c, M, 0.14, 0.66, 0.2, 0.1, '#7ee0a5');
        for (const u of [0.25, 0.62]) faceRect(c, M, u, 0.18, 0.12, 0.3, '#3a3f4b');
        cyl(c, x + 0.45, y + 0.68, 0.97, 0.06, 0.08, '#ffffff', '#6b3e26');
        cyl(c, x + 0.78, y + 0.68, 0.97, 0.06, 0.08, '#ffffff', '#6b3e26');
        for (let i = 0; i < 3; i++) cyl(c, x + 0.4 + i * 0.2, y + 0.45, 1.47, 0.06, 0.06, '#f4f1ea', '#e6e0d4');
        // pastry case
        const px = x + 1.3, pw = w - 1.45;
        box(c, px, y + 0.3, 0.97, pw, 0.55, 0.06, { base: '#d9d5cf', hi: false });
        const cakes = ['#f4c2c2', '#8b5a3c', '#f6e3a1', '#c9e4c5', '#7a4a35', '#ffd1dc'];
        const n = Math.max(3, Math.floor(pw / 0.26));
        for (let i = 0; i < n; i++) cyl(c, px + 0.16 + i * (pw - 0.3) / Math.max(1, n - 1), y + 0.58, 1.03, 0.08, 0.08, shade(cakes[i % 6], -0.12), cakes[i % 6], 'rgba(60,40,30,.4)');
        quad(c, [px, y + 0.85, 1.03], [px + pw, y + 0.85, 1.03], [px + pw, y + 0.85, 1.35], [px, y + 0.85, 1.35], 'rgba(200,230,250,.2)', 'rgba(255,255,255,.55)');
        quad(c, [px + pw, y + 0.3, 1.03], [px + pw, y + 0.85, 1.03], [px + pw, y + 0.85, 1.35], [px + pw, y + 0.3, 1.35], 'rgba(200,230,250,.16)', 'rgba(255,255,255,.45)');
        quad(c, [px, y + 0.3, 1.35], [px + pw, y + 0.3, 1.35], [px + pw, y + 0.85, 1.35], [px, y + 0.85, 1.35], 'rgba(225,242,255,.2)', 'rgba(255,255,255,.5)');
        return;
      }
      case 'menuboard': {
        const bx = o.x + 0.15, by = o.y + 0.5;
        for (const lx of [0.08, 0.58]) box(c, bx + lx, by - 0.04, 0, 0.05, 0.08, 1.3, { base: '#6b4a33' });
        box(c, bx, by, 0.3, 0.7, 0.04, 1.05, { base: '#2a2d2b', south: '#2f3331', east: '#232624', top: '#6b4a33' });
        const F = southFace(bx, by + 0.04, 0.3, 0.7, 1.05);
        faceRect(c, F, 0.03, 0.03, 0.94, 0.94, null, '#8a6a4d');
        faceText(c, F, [
          { text: 'MENU', y: 34, size: 26, color: '#ffe9b0', align: 'center' },
          { text: 'Latte 65', y: 76, size: 19, color: '#f4f1ea', x: 12 },
          { text: 'Mocha 70', y: 106, size: 19, color: '#f4f1ea', x: 12 },
          { text: 'Matcha 75', y: 136, size: 19, color: '#bfe3b4', x: 12 },
        ]);
        return;
      }
      case 'bistro':
        floorEllipse(c, o.x + 0.56, o.y + 0.58, 0.3, 'rgba(40,26,14,.13)', 0.002, 1);
        cyl(c, o.x + 0.5, o.y + 0.5, 0, 0.17, 0.03, '#2b2b30', '#3a3a42');
        cyl(c, o.x + 0.5, o.y + 0.5, 0.03, 0.035, 0.68, '#2b2b30', '#2b2b30', null);
        cyl(c, o.x + 0.5, o.y + 0.5, 0.71, 0.34, 0.05, '#cfc8bb', '#f2eee6');
        return;
      case 'cafestool':
        cyl(c, o.cx, o.cy, 0, 0.04, 0.42, '#2b2b30', '#2b2b30');
        cyl(c, o.cx, o.cy, 0.42, 0.19, 0.07, '#a8743f', '#c99a5e');
        return;
      case 'hologlobe': return drawHoloGlobe(c, o, off, t);
      case 'elevator': return drawElevator(c, o, ctx);
      case 'homewall': return drawHomeWallSeg(c, o, off);
      case 'vshop': return drawVShop(c, o, ctx.dark);
      case 'vcompany': return drawVCompany(c, o, ctx.dark);
      case 'vportico': return drawVPortico(c, o, ctx);
      case 'cypress': return drawCypress(c, o, ctx.dark);
      case 'olive': return drawOlive(c, o, ctx.dark);
      case 'atree': return drawAtriumTree(c, o, ctx.dark);
      case 'pod': return drawPod(c, o);
      case 'gtube': return drawGlassTube(c, o);
      case 'bougain': return drawBougain(c, o);
      case 'vpot': return drawVPot(c, o);
      case 'vlamp': return drawVLamp(c, o, ctx.dark);
      case 'vhouse': return drawVHouse(c, o, ctx.dark);
      case 'vfountain': return drawVFountain(c, o, t);
      case 'vparasol': return drawVParasol(c, o, ctx.dark);
      case 'vmail': return drawVMail(c, o, off);
      case 'vkitchen': return drawVKitchen(c, o, ctx.dark);
      case 'vbed': return drawVBed(c, o);
      case 'vnight': return drawVNight(c, o, ctx.dark);
      case 'vplant': return drawVPlant(c, o);
      case 'hometv': return drawHomeTv(c, o, off, t);
      case 'pooltable': {
        const x = o.x, y = o.y, w = o.w, d = o.d;
        floorShadow(c, x + 0.05, y + 0.1, w - 0.1, d - 0.15, 0.16);
        for (const [lx, ly] of [[0.22, 0.22], [w - 0.42, 0.22], [w / 2 - 0.1, 0.22], [0.22, d - 0.42], [w / 2 - 0.1, d - 0.42], [w - 0.42, d - 0.42]]) box(c, x + lx, y + ly, 0, 0.2, 0.2, 0.52, { base: '#4a2c1a', hi: false });
        box(c, x + 0.1, y + 0.1, 0.5, w - 0.2, d - 0.2, 0.2, { base: '#5c3420', top: '#6b3d25', south: '#61371f', east: '#4a2a18' });
        box(c, x + 0.04, y + 0.04, 0.7, w - 0.08, d - 0.08, 0.08, { base: '#6e4027', top: '#7b4a2d', south: '#5f3621', east: '#4f2c1a', hi: 'rgba(255,220,180,.3)' });
        quad(c, [x + 0.22, y + 0.22, 0.781], [x + w - 0.22, y + 0.22, 0.781], [x + w - 0.22, y + d - 0.22, 0.781], [x + 0.22, y + d - 0.22, 0.781], '#1f8a55', null);
        quad(c, [x + 0.22, y + 0.22, 0.782], [x + w - 0.22, y + 0.22, 0.782], [x + w - 0.22, y + 0.3, 0.782], [x + 0.22, y + 0.3, 0.782], 'rgba(0,0,0,.2)', null);
        quad(c, [x + 0.22, y + 0.22, 0.782], [x + 0.3, y + 0.22, 0.782], [x + 0.3, y + d - 0.22, 0.782], [x + 0.22, y + d - 0.22, 0.782], 'rgba(0,0,0,.14)', null);
        floorEllipse(c, x + w / 2, y + d / 2, 0.85, 'rgba(255,255,215,.1)', 0.783, 0.7);
        for (const [u, v] of [[0.2, 0.2], [w / 2, 0.16], [w - 0.2, 0.2], [0.2, d - 0.2], [w / 2, d - 0.16], [w - 0.2, d - 0.2]]) floorEllipse(c, x + u, y + v, 0.075, '#141010', 0.786, 1);
        for (let i = 1; i < 6; i++) { floorEllipse(c, x + (w * i) / 6, y + 0.1, 0.02, '#f1e4c8', 0.786, 1); floorEllipse(c, x + (w * i) / 6, y + d - 0.1, 0.02, '#f1e4c8', 0.786, 1); }
        const ball = (bx, by, col) => {
          const [px, py] = P(bx, by, 0.79);
          c.fillStyle = 'rgba(0,0,0,.25)'; c.beginPath(); c.ellipse(px + 0.8, py + 0.4, 2, 1, 0, 0, Math.PI * 2); c.fill();
          c.fillStyle = col; c.beginPath(); c.arc(px, py - 1.7, 2, 0, Math.PI * 2); c.fill();
          c.fillStyle = 'rgba(255,255,255,.7)'; c.fillRect(px - 0.9, py - 2.9, 0.9, 0.9);
        };
        const cols = ['#f5c518', '#1e5bd8', '#d62828', '#6a2c91', '#111111', '#f77f00', '#0b7a3e', '#7b2d26', '#f5c518', '#d62828'];
        let k = 0;
        const rx = x + w * 0.66, ry = y + d / 2;
        for (let r = 0; r < 4; r++) for (let j = 0; j <= r; j++) ball(rx + r * 0.1, ry + (j - r / 2) * 0.115, cols[k++ % cols.length]);
        ball(x + w * 0.27, y + d / 2 + 0.05, '#fbfaf5');
        return;
      }
      case 'cuerack': {
        const bx = o.x + 0.15, by = o.y + 0.45;
        floorShadow(c, bx, by - 0.1, 0.7, 0.3);
        box(c, bx, by - 0.1, 0, 0.7, 0.25, 0.12, { base: '#5c3420' });
        box(c, bx, by, 0.12, 0.7, 0.05, 1.75, { base: '#6e4027', south: '#6b3d25', east: '#4f2c1a', top: '#7b4a2d' });
        const F = southFace(bx, by + 0.05, 0.12, 0.7, 1.75);
        for (let i = 0; i < 5; i++) {
          const u = 0.12 + i * 0.17;
          faceRect(c, F, u, 0.02, 0.035, 0.93, '#d8b07a');
          faceRect(c, F, u, 0.02, 0.035, 0.28, '#3a2416');
          faceRect(c, F, u - 0.004, 0.94, 0.043, 0.03, '#f4f1ea');
        }
        faceRect(c, F, 0.06, 0.62, 0.88, 0.04, '#3a2416');
        return;
      }
      case 'aquarium': {
        const x = o.x + 0.1, y = o.y + 0.25, w = o.w - 0.2, d = 0.55;
        floorShadow(c, x, y, w, d, 0.12);
        box(c, x, y, 0, w, d, 0.75, { base: '#2b2633', top: '#3a3444', south: '#302a39', east: '#221e29' });
        box(c, x + 0.03, y + 0.03, 0.75, w - 0.06, d - 0.06, 0.8, { base: '#1f7fae', top: '#8fd8f4', south: '#2a8fc0', east: '#1f6f9c', hi: 'rgba(255,255,255,.4)' });
        const F = southFace(x + 0.03, y + d - 0.03, 0.75, w - 0.06, 0.8);
        faceRect(c, F, 0, 0.75, 1, 0.25, 'rgba(255,255,255,.08)');
        faceRect(c, F, 0, 0, 1, 0.12, '#d8c79a');
        for (const [u, h, col] of [[0.06, 0.6, '#2f9e5b'], [0.12, 0.42, '#4cc27a'], [0.86, 0.7, '#2f9e5b'], [0.92, 0.48, '#6fd18f'], [0.5, 0.25, '#3fae6a']]) faceRect(c, F, u, 0.1, 0.03, h, col);
        const ang = Math.atan2(HY, HX);
        for (const [col, ph, v, sp] of [['#ff8c42', 0.3, 0.5, 0.22], ['#ffd166', 1.1, 0.7, 0.17], ['#ff5d8f', 0.7, 0.32, 0.27], ['#7cf0ff', 1.6, 0.58, 0.2]]) {
          const q = (t * sp + ph) % 2;
          const u = q < 1 ? 0.12 + q * 0.76 : 0.88 - (q - 1) * 0.76;
          const dir = q < 1 ? 1 : -1;
          const [fx, fy] = F(u, v + Math.sin(t * 1.3 + ph * 9) * 0.03);
          const dx = Math.cos(ang) * dir, dy = Math.sin(ang) * dir;
          c.fillStyle = col;
          c.beginPath(); c.moveTo(fx - dx * 2.4, fy - dy * 2.4); c.lineTo(fx - dx * 5 - dy * 2, fy - dy * 5 + dx * 2); c.lineTo(fx - dx * 5 + dy * 2, fy - dy * 5 - dx * 2); c.closePath(); c.fill();
          c.beginPath(); c.ellipse(fx, fy, 3.2, 1.8, ang, 0, Math.PI * 2); c.fill();
        }
        c.fillStyle = 'rgba(255,255,255,.55)';
        for (let i = 0; i < 4; i++) { const v = ((t * 0.25 + i * 0.27) % 1) * 0.85 + 0.1; const [bx, by] = F(0.3 + (i % 2) * 0.04, v); c.beginPath(); c.arc(bx, by, 0.9, 0, Math.PI * 2); c.fill(); }
        box(c, x, y, 1.55, w, d, 0.06, { base: '#1c1a22' });
        return;
      }
      case 'lantern': {
        const lit = ctx.dark > 0.3;
        floorEllipse(c, o.x + 0.5, o.y + 0.5, 0.22, 'rgba(40,26,14,.12)', 0.002, 1);
        cyl(c, o.x + 0.5, o.y + 0.5, 0, 0.16, 0.06, '#3a2a20', '#4a362a');
        cyl(c, o.x + 0.5, o.y + 0.5, 0.06, 0.2, 0.72, lit ? '#ffd79a' : '#f4e2c2', lit ? '#ffe9c2' : '#fbf1de', 'rgba(120,80,40,.4)');
        c.strokeStyle = 'rgba(120,80,40,.35)'; c.lineWidth = 0.7;
        for (const z of [0.24, 0.42, 0.6]) { const [lx, ly] = P(o.x + 0.5, o.y + 0.5, z); c.beginPath(); c.ellipse(lx, ly, 0.2 * HX * 1.41, 0.2 * HY * 1.41, 0, 0, Math.PI); c.stroke(); }
        cyl(c, o.x + 0.5, o.y + 0.5, 0.78, 0.12, 0.04, '#3a2a20', '#4a362a');
        return;
      }
      case 'recliner': {
        const col = o.color, x = o.x, y = o.y;
        floorShadow(c, x + 0.1, y + 0.1, 0.8, 0.8, 0.1);
        box(c, x + 0.12, y + 0.12, 0, 0.76, 0.76, 0.3, { base: shade(col, -0.18) });
        box(c, x + 0.2, y + 0.15, 0.3, 0.6, 0.7, 0.1, { base: shade(col, 0.1), top: shade(col, 0.22) });
        box(c, x + 0.12, o.face === 'N' ? y + 0.66 : y + 0.12, 0.3, 0.76, 0.22, 0.6, { base: col, top: shade(col, 0.2) });
        box(c, x + 0.1, y + 0.15, 0.3, 0.12, 0.7, 0.24, { base: shade(col, 0.04) });
        box(c, x + 0.78, y + 0.15, 0.3, 0.12, 0.7, 0.24, { base: shade(col, 0.04) });
        return;
      }
      case 'lowtable': {
        floorShadow(c, o.x + 0.15, o.y + 0.15, 0.7, 0.7, 0.1);
        box(c, o.x + 0.15, o.y + 0.15, 0, 0.7, 0.7, 0.28, { base: '#5c3f2c', top: '#7a5640', south: '#5f412d', east: '#4a3222' });
        cyl(c, o.x + 0.62, o.y + 0.38, 0.28, 0.1, 0.04, '#9a8f84', '#b9afa4');
        for (const [u, v, h] of [[0.35, 0.42, 0.12], [0.55, 0.62, 0.18], [0.36, 0.66, 0.09]]) {
          cyl(c, o.x + u, o.y + v, 0.28, 0.045, h, '#f6efe0', '#fffaf0', 'rgba(120,100,80,.4)');
          const [fx, fy] = P(o.x + u, o.y + v, 0.28 + h);
          if (ctx.dark > 0.3) { const g = c.createRadialGradient(fx, fy - 3, 0, fx, fy - 3, 10); g.addColorStop(0, 'rgba(255,200,110,.45)'); g.addColorStop(1, 'rgba(255,200,110,0)'); c.fillStyle = g; c.fillRect(fx - 10, fy - 13, 20, 20); }
          c.fillStyle = '#ffcf6b'; c.beginPath(); c.ellipse(fx, fy - 2.6, 1.3, 2.6, 0, 0, Math.PI * 2); c.fill();
          c.fillStyle = '#fff4cf'; c.beginPath(); c.ellipse(fx, fy - 2, 0.6, 1.2, 0, 0, Math.PI * 2); c.fill();
        }
        return;
      }
      case 'cushion': {
        const [px, py] = P(o.cx, o.cy, 0);
        c.fillStyle = 'rgba(30,20,40,.16)'; c.beginPath(); c.ellipse(px, py + 2, 15, 7, 0, 0, Math.PI * 2); c.fill();
        box(c, o.cx - 0.3, o.cy - 0.3, 0, 0.6, 0.6, 0.13, { base: o.color, top: shade(o.color, 0.16), hi: false }, 'rgba(38,30,52,.35)');
        const [tx, ty] = P(o.cx, o.cy, 0.135); c.fillStyle = shade(o.color, -0.25); c.beginPath(); c.ellipse(tx, ty, 1.6, 0.9, 0, 0, Math.PI * 2); c.fill();
        return;
      }
      case 'arcade': {
        box(c, o.x + 0.15, o.y + 0.2, 0, 0.7, 0.65, 1.9, { base: '#5a3fd1', top: '#6f55e6' });
        const F = southFace(o.x + 0.15, o.y + 0.85, 0, 0.7, 1.9);
        faceRect(c, F, 0.1, 0.55, 0.8, 0.32, '#0e0b26');
        const g = Math.floor(t * 3) % 3;
        faceRect(c, F, 0.14, 0.59, 0.72, 0.24, ['#2ee6c8', '#ff6bd5', '#ffd166'][g]);
        faceRect(c, F, 0.18 + ((t * 0.5) % 0.6), 0.68, 0.06, 0.06, '#ffffff');
        faceRect(c, F, 0.1, 0.42, 0.8, 0.1, '#2b1f6b');
        faceRect(c, F, 0.25, 0.45, 0.08, 0.05, '#ff5a5f'); faceRect(c, F, 0.6, 0.45, 0.08, 0.05, '#ffd166');
        faceRect(c, F, 0.1, 0.9, 0.8, 0.07, '#ffd166');
        return;
      }
      default:
    }
  }


  // the office speaker (decor "speaker"): a cabinet with a tweeter and a woofer; while music plays on the PC the woofer
  // pumps, notes drift up and a little plate shows the song (Office.setMusic). Two finishes: black, walnut.
  function drawSpeaker(c, o, t, music) {
    const wood = (o.v || 0) % 2 === 1;
    const x = o.x + 0.22, y = o.y + 0.28, w = 0.56, d = 0.46, h = 1.3;
    floorShadow(c, x - 0.02, y + 0.02, w + 0.08, d + 0.06);
    box(c, x + 0.04, y + 0.04, 0, w - 0.08, d - 0.08, 0.06, { base: '#15171c', top: '#1d2027' });
    box(c, x, y, 0.06, w, d, h - 0.06, wood ? { base: '#6b4a2f', top: '#8a6343', south: '#5c3f27', east: '#4e3521' } : { base: '#22252c', top: '#2f333c', south: '#1c1f25', east: '#16181d' });
    const F = southFace(x, y + d, 0.06, w, h - 0.06);
    faceRect(c, F, 0.06, 0.04, 0.88, 0.92, wood ? '#2a2420' : '#14161a');
    const play = !!(music && music.on && music.playing);
    const beat = play && !REDUCED ? Math.abs(Math.sin(t * 7.3)) * (0.6 + 0.4 * Math.abs(Math.sin(t * 2.1))) : 0;
    // a cone: rings in the face's plane (the south face is upright: its u axis runs along the screen x and y)
    const cone = (v, r, k) => {
      const [cx, cy] = F(0.5, v), [ex, ey] = F(0.5 + r, v);
      const rx = Math.hypot(ex - cx, ey - cy), ry = rx * 1.05, rot = Math.atan2(ey - cy, ex - cx);
      const g = c.createRadialGradient(cx, cy, 0, cx, cy, rx);
      g.addColorStop(0, '#5b606b'); g.addColorStop(0.35, '#2a2d34'); g.addColorStop(0.8, '#0e0f12'); g.addColorStop(1, '#3a3e47');
      c.fillStyle = g; c.beginPath(); c.ellipse(cx, cy, rx, ry, rot, 0, Math.PI * 2); c.fill();
      c.strokeStyle = 'rgba(160,168,182,.55)'; c.lineWidth = 1; c.stroke();
      const dust = rx * (0.28 + k * 0.08);
      c.fillStyle = '#3d424c'; c.beginPath(); c.ellipse(cx, cy, dust, dust * 1.05, rot, 0, Math.PI * 2); c.fill();
      if (k > 0.05) { c.strokeStyle = `rgba(255,200,69,${0.25 + k * 0.45})`; c.lineWidth = 1.2; c.beginPath(); c.ellipse(cx, cy, rx * (1.05 + k * 0.25), ry * (1.05 + k * 0.25), rot, 0, Math.PI * 2); c.stroke(); }
    };
    cone(0.78, 0.13, beat * 0.4);
    cone(0.36, 0.3, beat);
    const [lx, ly] = F(0.86, 0.95);
    c.fillStyle = play ? '#3ad27d' : 'rgba(255,255,255,.18)'; c.beginPath(); c.arc(lx, ly, 1.3, 0, Math.PI * 2); c.fill();
    if (!play || REDUCED) return;
    const [tx, ty] = P(o.x + 0.5, o.y + 0.5, h + 0.35);
    {
      c.font = `600 13px ${DISPLAY}`; c.textAlign = 'center';
      for (let i = 0; i < 3; i++) {
        const k = ((t * 0.45 + i / 3) % 1);
        c.fillStyle = `rgba(255,214,110,${(1 - k) * 0.9})`;
        c.fillText(i % 2 ? '♫' : '♪', tx + Math.sin(k * 6 + i * 2) * 9 + (i - 1) * 12, ty - 2 - k * 30);
      }
    }
    c.textAlign = 'left'; c.textBaseline = 'alphabetic';
  }

  function drawChair(c, o, withBack) {
    const x = o.cx, y = o.cy;
    const [bx, by] = P(x, y, 0);
    floorEllipse(c, x, y, 0.3, 'rgba(30,22,16,.09)', 0.002, 0.9);
    c.lineCap = 'round';
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.3, ex = bx + Math.cos(a) * 11, ey = by - 2 + Math.sin(a) * 5;
      c.strokeStyle = '#1c1e24'; c.lineWidth = 2.4; c.beginPath(); c.moveTo(bx, by - 2); c.lineTo(ex, ey); c.stroke();
      c.fillStyle = '#121318'; c.beginPath(); c.arc(ex, ey + 1, 1.5, 0, Math.PI * 2); c.fill();
    }
    const [, sy] = P(x, y, 0.42);
    c.fillStyle = '#8f96a3'; c.fillRect(bx - 1.2, sy, 2.4, by - sy - 2);
    c.fillStyle = 'rgba(255,255,255,.5)'; c.fillRect(bx - 0.4, sy, 0.8, by - sy - 2);
    box(c, x - 0.25, y - 0.25, 0.42, 0.5, 0.5, 0.08, LOOK ? LOOK.chair : { base: '#23252c', top: '#2e3039', south: '#26282f', east: '#1d1f25' });
    // armrests
    const arm = (ax) => { box(c, ax, y - 0.12, 0.5, 0.05, 0.05, 0.22, { base: '#1e2026', hi: false }); box(c, ax - 0.01, y - 0.2, 0.72, 0.07, 0.3, 0.035, { base: '#2a2c34', top: '#353843' }); };
    if (o.face === 'N' || o.face === 'S') { arm(x - 0.3); if (!withBack || o.face === 'S') arm(x + 0.25); }
    if (withBack) drawChairBack(c, o);
  }
  // mesh back; for a chair facing north it stands between the sitter and the camera
  function drawChairBack(c, o) {
    const x = o.cx, y = o.cy;
    const by = o.face === 'N' ? y + 0.2 : o.face === 'S' ? y - 0.27 : null;
    if (by == null) return;
    box(c, x - 0.25, by, 0.5, 0.5, 0.07, 0.6, { base: '#1f2128', south: '#262830', top: '#33363f', east: '#1a1b21' });
    const F = southFace(x - 0.25, by + 0.07, 0.5, 0.5, 0.6);
    faceRect(c, F, 0.08, 0.1, 0.84, 0.8, '#30333d');
    faceRect(c, F, 0.3, 0.42, 0.4, 0.12, 'rgba(255,255,255,.05)');   // lumbar
    if (o.face === 'N') { box(c, x + 0.25, y - 0.12, 0.5, 0.05, 0.05, 0.22, { base: '#1e2026', hi: false }); box(c, x + 0.24, y - 0.2, 0.72, 0.07, 0.3, 0.035, { base: '#2a2c34', top: '#353843' }); }
  }

  // a cup, mug or can standing at (sx, sy) in world pixels
  function drawCup(c, sx, sy, kind, full) {
    const w = kind === 'soda' ? 2.8 : kind === 'water' ? 3.2 : 3.6, h = kind === 'soda' ? 7 : kind === 'water' ? 8 : 6.4;
    const body = kind === 'soda' ? '#e2495b' : kind === 'water' ? 'rgba(175,220,245,.9)' : '#f4f1ea';
    c.lineWidth = 0.8; c.strokeStyle = 'rgba(30,25,40,.55)';
    if (kind === 'coffee') { c.beginPath(); c.arc(sx + w + 0.6, sy - h * 0.55, 1.9, -Math.PI / 2, Math.PI / 2); c.stroke(); }
    c.beginPath(); c.moveTo(sx - w, sy - h); c.lineTo(sx - w * 0.85, sy); c.ellipse(sx, sy, w * 0.85, w * 0.38, 0, Math.PI, 0, true); c.lineTo(sx + w, sy - h); c.closePath();
    c.fillStyle = body; c.fill(); c.stroke();
    if (kind === 'soda') { c.fillStyle = '#ffffff'; c.fillRect(sx - w * 0.9, sy - h * 0.62, w * 1.8, 1.2); }
    if (kind === 'water' && full) { c.fillStyle = 'rgba(90,170,230,.55)'; c.fillRect(sx - w * 0.88, sy - h * 0.6, w * 1.76, h * 0.6); }
    c.beginPath(); c.ellipse(sx, sy - h, w, w * 0.42, 0, 0, Math.PI * 2);
    c.fillStyle = kind === 'soda' ? '#c9ced6' : kind === 'coffee' ? (full ? '#5b3520' : '#ddd3c4') : (full ? '#cdeefc' : 'rgba(225,240,250,.95)');
    c.fill(); c.stroke();
    if (kind === 'coffee' && full) { c.fillStyle = 'rgba(255,240,220,.5)'; c.beginPath(); c.ellipse(sx - 0.8, sy - h - 0.2, w * 0.4, w * 0.16, 0, 0, Math.PI * 2); c.fill(); }
  }
  // where cups stand on each kind of surface
  function cupSlots(o) {
    if (o.type === 'desk') return [[0.32, 0.86], [1.46, 0.88], [1.0, 0.5]].map(([u, v]) => ({ x: o.x + u, y: o.y + v, z: 0.79 }));
    if (o.type === 'bossdesk') return [[1.25, 0.84], [1.86, 0.6], [0.42, 0.86]].map(([u, v]) => ({ x: o.x + u, y: o.y + v, z: 0.8 }));
    if (o.type === 'bistro') return [[0.3, 0.52], [0.7, 0.48]].map(([u, v]) => ({ x: o.x + u, y: o.y + v, z: 0.76 }));
    if (o.type === 'hightable') return [[0.4, 0.62], [1.25, 0.45], [1.62, 0.68]].map(([u, v]) => ({ x: o.x + u, y: o.y + v, z: 1.06 }));
    return [];
  }
  const surfKey = (o) => `${o.type}:${o.x},${o.y}`;
  const DRINK_TEXT = { coffee: ['☕', 'กดกาแฟ'], soda: ['🥤', 'กดน้ำอัดลม'], water: ['💧', 'กดน้ำเย็น'] };

  // the garden's tree: a stone planter, a thick trunk, a wide canopy and vines hanging down
  function drawBigTree(c, o) {
    const cx = o.x + 1, cy = o.y + 1;
    const rnd = seeded('tree');
    floorEllipse(c, cx + 0.25, cy + 0.25, 1.7, 'rgba(30,45,20,.13)', 0.003, 0.95);
    cyl(c, cx, cy, 0, 0.95, 0.36, '#b8ab94', '#cdc2ac', 'rgba(70,60,50,.45)');
    floorEllipse(c, cx, cy, 0.82, '#5b4330', 0.36);
    // moss and little ferns on the soil
    for (let i = 0; i < 9; i++) {
      const a = rnd() * Math.PI * 2, r = 0.35 + rnd() * 0.4;
      const [mx, my] = P(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 0.37);
      c.fillStyle = i % 3 ? '#5f9a4c' : '#78b45e';
      c.beginPath(); c.ellipse(mx, my, 5 + rnd() * 3, 2.5, 0, 0, Math.PI * 2); c.fill();
    }
    const [bx, by] = P(cx, cy, 0.36), [, ty] = P(cx, cy, 2.6);
    // roots over the soil
    c.strokeStyle = '#5c3f2a'; c.lineCap = 'round';
    for (const [dx, dy, wdt] of [[-16, 5, 4], [14, 6, 4], [-6, 9, 3], [9, -3, 3]]) { c.lineWidth = wdt; c.beginPath(); c.moveTo(bx, by - 3); c.quadraticCurveTo(bx + dx * 0.5, by + dy * 0.2, bx + dx, by + dy); c.stroke(); }
    // trunk, slightly leaning, with a darker side
    c.beginPath();
    c.moveTo(bx - 9, by); c.bezierCurveTo(bx - 7, by - 30, bx - 8, ty + 25, bx - 5, ty);
    c.lineTo(bx + 5, ty); c.bezierCurveTo(bx + 6, ty + 25, bx + 7, by - 30, bx + 10, by); c.closePath();
    c.fillStyle = '#5e4038'; c.fill(); c.strokeStyle = 'rgba(40,24,22,.6)'; c.lineWidth = 1; c.stroke();
    c.beginPath(); c.moveTo(bx + 2, by); c.bezierCurveTo(bx + 3, by - 30, bx + 3, ty + 25, bx + 1, ty); c.lineTo(bx + 5, ty); c.bezierCurveTo(bx + 6, ty + 25, bx + 7, by - 30, bx + 10, by); c.closePath();
    c.fillStyle = 'rgba(40,25,15,.3)'; c.fill();
    c.strokeStyle = 'rgba(50,32,20,.35)'; c.lineWidth = 0.8; c.beginPath();
    for (let i = 0; i < 6; i++) { const yy = by - 10 - i * ((by - ty) / 7); c.moveTo(bx - 5, yy); c.quadraticCurveTo(bx, yy - 3, bx + 4, yy + 1); }
    c.stroke();
    // branches
    c.strokeStyle = '#563a33';
    for (const [ex, ey, wdt] of [[-48, -18, 6], [44, -24, 6], [-20, -42, 5], [24, -46, 5], [-60, 2, 4], [56, -2, 4]]) { c.lineWidth = wdt; c.beginPath(); c.moveTo(bx, ty + 14); c.quadraticCurveTo(bx + ex * 0.4, ty + ey * 0.2, bx + ex, ty + ey); c.stroke(); }
    // canopy: darker clusters at the back, lighter ones in front
    const [, ky] = P(cx, cy, 3.15);
    const blobs = [];
    for (let i = 0; i < 24; i++) {
      const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd());
      blobs.push({ x: bx + Math.cos(a) * r * 88, y: ky + Math.sin(a) * r * 40 - rnd() * 18, r: 26 + rnd() * 16 });
    }
    blobs.sort((p, q) => p.y - q.y);
    const vines = [];
    blobs.forEach((b, i) => {
      const front = (b.y - ky + 40) / 80;
      // sakura: deeper pink at the back, nearly white at the front
      c.fillStyle = mix(mix('#e07fa3', '#ffc9da', clamp(front, 0, 1)), '#f6a6c1', (i % 5) * 0.05);
      c.beginPath(); c.arc(b.x, b.y, b.r, 0, Math.PI * 2); c.fill();
      c.fillStyle = 'rgba(255,245,250,.28)'; c.beginPath(); c.arc(b.x - b.r * 0.3, b.y - b.r * 0.35, b.r * 0.55, 0, Math.PI * 2); c.fill();
      if (b.y > ky - 10 || i % 3 === 0) vines.push(b);
    });
    // single blossoms all over the crown
    for (let i = 0; i < 90; i++) { const b = blobs[Math.floor(rnd() * blobs.length)]; c.fillStyle = ['#ffffff', '#ffe3ec', '#ff9fbf', '#ffd0df'][i % 4]; c.beginPath(); c.arc(b.x + (rnd() - 0.5) * b.r * 1.6, b.y + (rnd() - 0.5) * b.r * 1.6, 1.4 + rnd() * 1.2, 0, Math.PI * 2); c.fill(); }
    // vines hanging down from the canopy's underside
    for (const b of vines) {
      const x0 = b.x + (rnd() - 0.5) * b.r, y0 = b.y + b.r * 0.6, len = 40 + rnd() * 62, sway = (rnd() - 0.5) * 14;
      // weeping branches strung with blossom
      c.strokeStyle = '#7a4f4a'; c.lineWidth = 1;
      c.beginPath(); c.moveTo(x0, y0); c.quadraticCurveTo(x0 + sway, y0 + len * 0.6, x0 + sway * 0.4, y0 + len); c.stroke();
      for (let k = 0.15; k < 1; k += 0.17) {
        const vx = x0 + sway * (2 * k * (1 - k) + k * k * 0.4), vy = y0 + len * k;
        c.fillStyle = k > 0.8 ? '#ffe3ec' : '#ffb3cb';
        c.beginPath(); c.ellipse(vx + (k * 10 % 2 > 1 ? 2.2 : -2.2), vy, 2.6, 1.5, k * 3, 0, Math.PI * 2); c.fill();
      }
    }
  }
  // the office light switch: a small console against the wall, a big rocker and a lamp that shows the state
  function drawLightPanel(c, o, off) {
    const x = o.x + 0.3, y = o.y + 0.3;
    floorShadow(c, x - 0.05, y, 0.5, 0.45);
    box(c, x, y, 0, 0.4, 0.36, 1.0, { base: '#2c303b', top: '#3a3f4c', hi: 'rgba(255,255,255,.25)' });
    box(c, x - 0.04, y - 0.02, 1.0, 0.48, 0.4, 0.06, { base: GOLD });
    const F = southFace(x + 0.04, y + 0.36, 0.25, 0.32, 0.62);
    faceRect(c, F, 0, 0, 1, 1, '#f3efe6', null);
    faceRect(c, F, 0.25, off ? 0.18 : 0.46, 0.5, 0.36, off ? '#9aa0ab' : '#ffc845');
    const [lx, ly] = P(x + 0.2, y + 0.18, 1.12);
    if (!off) { const g = c.createRadialGradient(lx, ly, 0, lx, ly, 12); g.addColorStop(0, 'rgba(255,214,120,.8)'); g.addColorStop(1, 'rgba(255,214,120,0)'); c.fillStyle = g; c.fillRect(lx - 12, ly - 12, 24, 24); }
    c.fillStyle = off ? '#5a606c' : '#fff3c4'; c.beginPath(); c.arc(lx, ly, 3, 0, Math.PI * 2); c.fill();
  }
  const treeLit = (off) => off.scene !== 'village' && (!!off.lightsOff || off.day.dark > 0.3);
  // warm bulbs strung in swags across the crown and down a few hanging branches
  let fairyBulbs = null;
  function drawFairyLights(c, o, t) {
    const [cx, cy] = P(o.x + 1, o.y + 1, 3.15);
    if (!fairyBulbs) {
      const rnd = seeded('fairy'), list = [];
      for (const [y0, span, sag] of [[-34, 70, 14], [-10, 92, 18], [16, 84, 16], [38, 60, 10]]) {
        for (let u = -1; u <= 1.001; u += 0.11) list.push({ x: u * span + (rnd() - 0.5) * 3, y: y0 + sag * (1 - u * u) + (rnd() - 0.5) * 3, ph: rnd() * 6 });
      }
      for (let i = 0; i < 7; i++) { const x = (rnd() - 0.5) * 140; for (let k = 1; k <= 4; k++) list.push({ x: x + (rnd() - 0.5) * 3, y: 40 + k * 14, ph: rnd() * 6 }); }
      fairyBulbs = list;
    }
    c.strokeStyle = 'rgba(70,50,30,.45)'; c.lineWidth = 0.7;
    for (const b of fairyBulbs) {
      const a = 0.55 + 0.45 * Math.sin(t * 3 + b.ph), x = cx + b.x, y = cy + b.y;
      const g = c.createRadialGradient(x, y, 0, x, y, 7);
      g.addColorStop(0, `rgba(255,214,110,${0.55 * a})`); g.addColorStop(1, 'rgba(255,214,110,0)');
      c.fillStyle = g; c.fillRect(x - 7, y - 7, 14, 14);
      c.fillStyle = `rgba(255,${236 + Math.round(19 * a)},${150 + Math.round(60 * a)},1)`;
      c.beginPath(); c.arc(x, y, 1.7, 0, Math.PI * 2); c.fill();
    }
  }
  function drawBench(c, o) {
    floorShadow(c, o.x + 0.1, o.y + 0.2, o.w - 0.2, o.d - 0.4);
    const legs = o.face === 'N' ? [[o.x + 0.2, o.y + 0.4], [o.x + o.w - 0.32, o.y + 0.4]] : [[o.x + 0.4, o.y + 0.2], [o.x + 0.4, o.y + o.d - 0.32]];
    for (const [lx, ly] of legs) box(c, lx, ly, 0, 0.12, 0.12, 0.38, { base: '#2c303b', hi: false });
    if (o.face === 'N') box(c, o.x + 0.1, o.y + 0.25, 0.38, o.w - 0.2, 0.5, 0.07, { base: '#b98a5c', top: '#cfa274' });
    else box(c, o.x + 0.25, o.y + 0.1, 0.38, 0.5, o.d - 0.2, 0.07, { base: '#b98a5c', top: '#cfa274' });
  }
  function drawPlant(c, x, y, v, t) {
    const sway = 0; void t;
    floorEllipse(c, x + 0.06, y + 0.06, 0.3, 'rgba(30,22,16,.09)', 0.002, 0.9);
    cyl(c, x, y, 0, 0.24, 0.42, '#f1eee8', '#d8d1c4');
    floorEllipse(c, x, y, 0.21, '#5a3f2b', 0.42);
    const [px, py] = P(x, y, 0.42);
    c.save(); c.translate(px, py);
    const leaf = (ang, len, wid, col) => {
      c.save(); c.rotate(ang + sway * 0.03);
      c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(wid, -len * 0.5, 0, -len); c.quadraticCurveTo(-wid, -len * 0.5, 0, 0);
      c.fillStyle = col; c.fill(); c.strokeStyle = 'rgba(25,60,40,.55)'; c.lineWidth = 0.9; c.stroke();
      c.restore();
    };
    if (v === 0) {
      for (let i = 0; i < 9; i++) leaf(-1.25 + i * 0.31, 30 + (i % 3) * 6, 9, i % 2 ? '#3e9b62' : '#2f8452');
    } else if (v === 1) {
      for (let i = 0; i < 6; i++) leaf(-0.45 + i * 0.18, 44 + (i % 2) * 8, 4.5, i % 2 ? '#4a8f4f' : '#5aa65e');
    } else {
      for (let i = 0; i < 7; i++) leaf(-1.1 + i * 0.37, 26, 12, i % 2 ? '#48a86b' : '#3b915b');
      c.fillStyle = '#ffd166'; c.beginPath(); c.arc(-4, -22, 2, 0, Math.PI * 2); c.fill();
    }
    c.restore();
  }

  /* ---------- a touch of ancient Greece: columns, statues, amphorae, braziers ---------- */

  // Ivy along a screen-space polyline: a thin stem, leaves on alternate sides and the odd small flower.
  const IVY = ['#3f7d3a', '#4f8f45', '#5fa04e', '#376f33', '#6aae58'];
  function vine(c, pts, rnd, opt = {}) {
    if (pts.length < 2) return;
    const step = opt.step || 4.5, size = opt.size || 1;
    c.strokeStyle = '#4d6a32'; c.lineWidth = 1.1 * size; c.lineCap = 'round'; c.lineJoin = 'round';
    c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke();
    let side = 1;
    for (let i = 1; i < pts.length; i++) {
      const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
      const len = Math.hypot(x1 - x0, y1 - y0);
      if (!len) continue;
      const a = Math.atan2(y1 - y0, x1 - x0);
      for (let d = rnd() * step; d < len; d += step * (0.7 + rnd() * 0.6)) {
        const x = x0 + ((x1 - x0) * d) / len, y = y0 + ((y1 - y0) * d) / len;
        side = -side;
        const la = a + side * (0.9 + rnd() * 0.5), r = (2.2 + rnd() * 1.6) * size;
        c.fillStyle = IVY[Math.floor(rnd() * IVY.length)];
        c.beginPath(); c.ellipse(x + Math.cos(la) * r * 0.9, y + Math.sin(la) * r * 0.9, r, r * 0.62, la, 0, Math.PI * 2); c.fill();
        if (opt.flowers && rnd() < opt.flowers) {
          c.fillStyle = rnd() < 0.5 ? '#fff6e8' : '#ffc2d6';
          c.beginPath(); c.arc(x + Math.cos(la) * r * 1.7, y + Math.sin(la) * r * 1.7, 1.4 * size, 0, Math.PI * 2); c.fill();
        }
      }
    }
  }
  // Points for vines, given a function from (u along, z up) to screen: a sagging swag, a hanging strand, a climbing shoot.
  const swagPts = (F, u0, u1, z, sag) => Array.from({ length: 9 }, (_, k) => F(u0 + ((u1 - u0) * k) / 8, z - sag * Math.sin((Math.PI * k) / 8)));
  const strandPts = (F, u, z, len, rnd) => { const ph = rnd() * 6; return Array.from({ length: 10 }, (_, k) => F(u + 0.07 * Math.sin(k * 1.4 + ph), z - (len * k) / 9)); };
  const climbPts = (F, u, z, len, rnd) => { const ph = rnd() * 6; return Array.from({ length: 10 }, (_, k) => F(u + 0.08 * Math.sin(k * 1.2 + ph), z + (len * k) / 9)); };
  // A shoot spiralling up a round post at (x, y): only the half facing the camera is drawn, in pieces.
  function spiralPts(x, y, r, z0, z1, turns) {
    const segs = [];
    let cur = [];
    for (let k = 0; k <= turns * 12; k++) {
      const a = (k / 12) * Math.PI * 2, z = z0 + ((z1 - z0) * k) / (turns * 12);
      if (Math.cos(a) + Math.sin(a) > -0.3) cur.push(P(x + Math.cos(a) * r, y + Math.sin(a) * r, z));
      else if (cur.length) { segs.push(cur); cur = []; }
    }
    if (cur.length) segs.push(cur);
    return segs;
  }

  const MARBLE = { base: '#eee8dc', top: '#f8f4ec', south: '#e3dbcc', east: '#cfc5b2' };
  const GOLD = '#d9a441';
  // Fluted Ionic column standing at (x, y) from z0, h tall, shaft radius r.
  function drawColumn(c, x, y, z0, h, r, opt = {}) {
    const p = r * 1.4;
    box(c, x - p, y - p, z0, p * 2, p * 2, 0.08, MARBLE);
    cyl(c, x, y, z0 + 0.08, r * 1.12, 0.05, '#e6dfd1', '#f1ece2');
    const s0 = z0 + 0.13, sh = h - 0.13 - 0.15;
    const [bx] = P(x, y), rx = r * HX * 1.41;
    const g = c.createLinearGradient(bx - rx, 0, bx + rx, 0);
    g.addColorStop(0, '#fbf8f2'); g.addColorStop(0.45, '#eee7da'); g.addColorStop(1, '#c9bea9');
    cyl(c, x, y, s0, r, sh, g, '#f4efe6');
    const [, yb] = P(x, y, s0), [, yt] = P(x, y, s0 + sh);
    c.strokeStyle = 'rgba(120,100,75,.22)'; c.lineWidth = 0.7; c.beginPath();
    for (const k of [-0.62, -0.25, 0.12, 0.5]) { const fx = bx + rx * k; c.moveTo(fx, yb + 1.5); c.lineTo(fx, yt + 1); }
    c.stroke();
    if (opt.ivy) {
      const rnd = seeded(`ivy${x},${y}`);
      for (const seg of spiralPts(x, y, r * 1.05, s0, s0 + sh * (0.7 + rnd() * 0.3), 2.5)) vine(c, seg, rnd, { flowers: 0.06 });
    }
    const zc = s0 + sh;
    cyl(c, x, y, zc, r * 1.15, 0.06, '#efe9dd', '#f6f2ea');
    const [cx, cy] = P(x, y, zc + 0.05);
    for (const sx of [-1, 1]) {                                   // the Ionic volutes
      c.beginPath(); c.arc(cx + sx * rx * 1.25, cy + 1.5, 2.6, 0, Math.PI * 2); c.fillStyle = '#efe8db'; c.fill();
      c.strokeStyle = GOLD; c.lineWidth = 0.9; c.stroke();
      c.beginPath(); c.arc(cx + sx * rx * 1.25, cy + 1.5, 1, 0, Math.PI * 2); c.stroke();
    }
    box(c, x - p, y - p, zc + 0.06, p * 2, p * 2, 0.09, MARBLE);
    quad(c, [x - p, y + p, zc + 0.1], [x + p, y + p, zc + 0.1], [x + p, y + p, zc + 0.12], [x - p, y + p, zc + 0.12], GOLD, null);
  }

  // Marble god on a pedestal: v 0 = Zeus with a golden thunderbolt, 1 = Athena with spear and shield.
  function drawStatue(c, o) {
    const x = o.x + 0.5, y = o.y + 0.5, ph = 0.7;
    floorShadow(c, o.x + 0.18, o.y + 0.18, 0.64, 0.64, 0.12);
    box(c, x - 0.32, y - 0.32, 0, 0.64, 0.64, 0.1, MARBLE);
    box(c, x - 0.26, y - 0.26, 0.1, 0.52, 0.52, ph - 0.18, MARBLE);
    quad(c, [x - 0.26, y + 0.26, ph - 0.2], [x + 0.26, y + 0.26, ph - 0.2], [x + 0.26, y + 0.26, ph - 0.16], [x - 0.26, y + 0.26, ph - 0.16], GOLD, null);
    box(c, x - 0.3, y - 0.3, ph - 0.08, 0.6, 0.6, 0.08, MARBLE);
    const [bx, by] = P(x, y, ph);
    const stone = '#f1ece3', edge = 'rgba(90,80,70,.4)';
    c.save(); c.translate(bx, by);
    c.lineJoin = 'round'; c.lineCap = 'round';
    // robe from the feet to the shoulders
    c.beginPath(); c.moveTo(-8, 0); c.lineTo(8, 0); c.lineTo(6, -22); c.quadraticCurveTo(7, -28, 4, -30); c.lineTo(-4, -30); c.quadraticCurveTo(-7, -28, -6, -22); c.closePath();
    const g = c.createLinearGradient(-8, 0, 8, 0); g.addColorStop(0, '#fbf8f2'); g.addColorStop(1, '#d6ccba');
    c.fillStyle = g; c.fill(); c.strokeStyle = edge; c.lineWidth = 0.8; c.stroke();
    c.strokeStyle = 'rgba(120,105,85,.28)'; c.beginPath();
    for (const fx of [-4, -1, 2, 5]) { c.moveTo(fx, -1); c.quadraticCurveTo(fx + 1, -12, fx * 0.7, -24); }
    c.moveTo(-6, -22); c.quadraticCurveTo(0, -16, 6, -25);                               // the sash
    c.stroke();
    c.fillStyle = stone; c.strokeStyle = edge; c.beginPath(); c.arc(0, -34, 4.4, 0, Math.PI * 2); c.fill(); c.stroke();
    if (o.v === 1) {
      c.fillStyle = '#e8e1d4'; c.beginPath(); c.moveTo(-4.6, -35); c.quadraticCurveTo(0, -43, 5, -36); c.lineTo(6, -33); c.lineTo(-4, -36); c.closePath(); c.fill(); c.stroke(); // helmet
      c.strokeStyle = GOLD; c.lineWidth = 1.2; c.beginPath(); c.moveTo(-1, -40); c.quadraticCurveTo(-6, -46, -9, -38); c.stroke();      // crest
      c.strokeStyle = '#b89a62'; c.lineWidth = 1.4; c.beginPath(); c.moveTo(-9, 0); c.lineTo(-11, -48); c.stroke();                      // spear
      c.fillStyle = GOLD; c.beginPath(); c.moveTo(-11, -49); c.lineTo(-13, -44); c.lineTo(-9.5, -44); c.closePath(); c.fill();
      c.fillStyle = stone; c.strokeStyle = edge; c.lineWidth = 0.8; c.beginPath(); c.ellipse(7, -12, 5.5, 7, 0, 0, Math.PI * 2); c.fill(); c.stroke(); // shield
      c.strokeStyle = GOLD; c.beginPath(); c.ellipse(7, -12, 3.6, 4.8, 0, 0, Math.PI * 2); c.stroke();
    } else {
      c.fillStyle = '#e4dccd'; c.beginPath(); c.moveTo(-3.6, -32); c.quadraticCurveTo(0, -24, 3.6, -32); c.closePath(); c.fill();         // beard
      c.strokeStyle = GOLD; c.lineWidth = 1; c.beginPath(); c.arc(0, -34, 4.6, Math.PI * 1.05, Math.PI * 1.95); c.stroke();          // laurel
      c.strokeStyle = stone; c.lineWidth = 2.6; c.beginPath(); c.moveTo(5, -27); c.lineTo(10, -38); c.stroke();                       // raised arm
      c.fillStyle = GOLD; c.strokeStyle = '#a8761f'; c.lineWidth = 0.6;                                                                // thunderbolt
      c.beginPath(); c.moveTo(11, -48); c.lineTo(8, -40); c.lineTo(11, -40); c.lineTo(8.5, -32); c.lineTo(13.5, -42); c.lineTo(10.5, -42); c.lineTo(13, -48); c.closePath(); c.fill(); c.stroke();
    }
    c.restore();
  }

  // Terracotta amphora with a black band of Greek key and a sprig of olive.
  function drawAmphora(c, o) {
    const x = o.x + 0.5, y = o.y + 0.5;
    floorEllipse(c, x + 0.05, y + 0.06, 0.26, 'rgba(40,26,14,.14)', 0.002, 0.9);
    const [bx, by] = P(x, y, 0);
    const clay = o.v ? '#c56a3c' : '#b85e34', ink = '#2a1d17';
    c.save(); c.translate(bx, by);
    const body = () => { c.beginPath(); c.moveTo(-3.5, 0); c.quadraticCurveTo(-13, -10, -9, -20); c.quadraticCurveTo(-6, -25, -3.6, -26); c.lineTo(-3.6, -31); c.lineTo(3.6, -31); c.lineTo(3.6, -26); c.quadraticCurveTo(6, -25, 9, -20); c.quadraticCurveTo(13, -10, 3.5, 0); c.closePath(); };
    body();
    const g = c.createLinearGradient(-11, 0, 11, 0); g.addColorStop(0, shade(clay, 0.2)); g.addColorStop(0.5, clay); g.addColorStop(1, shade(clay, -0.3));
    c.fillStyle = g; c.fill();
    c.save(); body(); c.clip();
    c.fillStyle = ink; c.fillRect(-14, -21, 28, 9); c.fillRect(-14, -5, 28, 2);
    c.strokeStyle = shade(clay, 0.1); c.lineWidth = 0.8; c.beginPath();
    for (let u = -12; u < 12; u += 4) { c.moveTo(u, -13.5); c.lineTo(u, -19); c.lineTo(u + 3, -19); c.lineTo(u + 3, -15.5); c.lineTo(u + 1.5, -15.5); }
    c.stroke();
    c.restore();
    body(); c.strokeStyle = 'rgba(60,30,15,.6)'; c.lineWidth = 0.8; c.stroke();
    c.strokeStyle = ink; c.lineWidth = 1.4;
    for (const s of [-1, 1]) { c.beginPath(); c.moveTo(s * 3.6, -29); c.quadraticCurveTo(s * 10, -30, s * 7.5, -21); c.stroke(); }
    c.fillStyle = shade(clay, 0.1); c.lineWidth = 0.8; c.beginPath(); c.ellipse(0, -31, 4.6, 1.8, 0, 0, Math.PI * 2); c.fill(); c.stroke();
    c.strokeStyle = '#5a6b3a'; c.lineWidth = 0.9; c.beginPath(); c.moveTo(0, -31); c.quadraticCurveTo(-3, -40, -8, -46); c.moveTo(0, -31); c.quadraticCurveTo(4, -38, 6, -44); c.stroke();
    c.fillStyle = '#7f9a55';
    for (const [lx, ly, a] of [[-3, -37, -0.8], [-6, -42, -1], [-8, -46, -1.3], [3, -36, 0.7], [5, -41, 0.9], [-1, -40, 0.3]]) { c.beginPath(); c.ellipse(lx, ly, 2.6, 1, a, 0, Math.PI * 2); c.fill(); }
    c.restore();
  }

  // Bronze tripod brazier with a fire in it (a still flame: it lives in the static cache).
  function drawBrazier(c, o, dark) {
    const x = o.x + 0.5, y = o.y + 0.5;
    floorEllipse(c, x, y, 0.3, 'rgba(40,26,14,.12)', 0.002, 0.9);
    const [bx, by] = P(x, y, 0), [, ty] = P(x, y, 0.75);
    c.strokeStyle = '#7a5a2c'; c.lineWidth = 1.6;
    c.beginPath(); for (const dx of [-8, 0, 8]) { c.moveTo(bx + dx, by + (dx ? -2 : 3)); c.lineTo(bx + dx * 0.4, ty); } c.stroke();
    c.beginPath(); c.moveTo(bx - 11, ty); c.quadraticCurveTo(bx, ty + 13, bx + 11, ty); c.closePath(); c.fillStyle = '#8a6430'; c.fill();
    c.fillStyle = GOLD; c.beginPath(); c.ellipse(bx, ty, 11, 4.5, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#3a2416'; c.beginPath(); c.ellipse(bx, ty, 9, 3.4, 0, 0, Math.PI * 2); c.fill();
    const flame = (fx, h, w, col) => { c.fillStyle = col; c.beginPath(); c.moveTo(bx + fx - w, ty); c.quadraticCurveTo(bx + fx - w, ty - h * 0.55, bx + fx, ty - h); c.quadraticCurveTo(bx + fx + w, ty - h * 0.55, bx + fx + w, ty); c.closePath(); c.fill(); };
    flame(-3, 13, 4, '#ff7a2a'); flame(3, 11, 4, '#ff8f2e'); flame(0, 17, 5, '#ff9a2e'); flame(0, 11, 3, '#ffd45a'); flame(0, 6, 1.8, '#fff3c0');
    void dark;
  }

  // The colossal Zeus of Olympia: ivory and gold, enthroned, sceptre with an eagle in one hand and a thunderbolt in the other.
  // 4 x 2 tiles, about five storeys of people tall; drawn in column slices like the meeting table.
  const GILT = { base: '#d9a441', top: '#f2cd6e', south: '#c8902e', east: '#a8741f', hi: 'rgba(255,240,190,.6)' };
  function drawColossus(c, o) {
    const x = o.x, y = o.y, cx = x + 2;
    floorShadow(c, x, y + 0.05, 4, 1.95, 0.14);
    // two marble steps with a gold key band
    box(c, x + 0.02, y + 0.05, 0, 3.96, 1.95, 0.25, MARBLE);
    box(c, x + 0.22, y + 0.15, 0.25, 3.56, 1.7, 0.25, MARBLE);
    quad(c, [x + 0.02, y + 2, 0.08], [x + 3.98, y + 2, 0.08], [x + 3.98, y + 2, 0.14], [x + 0.02, y + 2, 0.14], GOLD, null);
    meanderFace(c, x + 0.3, x + 3.7, y + 1.85, 0.3, 0.14);
    // the throne: a tall gilded back crowned with a sun disc, a starry inner panel, arms and a seat
    box(c, x + 0.6, y + 0.2, 0.5, 2.8, 0.42, 4.25, GILT);
    poly(c, [P(x + 0.8, y + 0.62, 1.4), P(x + 3.2, y + 0.62, 1.4), P(x + 3.2, y + 0.62, 4.5), P(x + 0.8, y + 0.62, 4.5)], '#22306a', 'rgba(168,116,31,.9)', 1.4);
    c.fillStyle = '#f2cd6e';
    for (const [u, v] of [[0.12, 0.85], [0.88, 0.88], [0.1, 0.5], [0.9, 0.55], [0.2, 0.2], [0.82, 0.25]]) { const [qx, qy] = P(x + 0.8 + u * 2.4, y + 0.62, 1.4 + v * 3.1); c.beginPath(); c.arc(qx, qy, 1.8, 0, Math.PI * 2); c.fill(); }
    const [sx, sy] = P(cx, y + 0.3, 5.05);
    const halo = c.createRadialGradient(sx, sy, 0, sx, sy, 40);
    halo.addColorStop(0, 'rgba(255,236,160,.9)'); halo.addColorStop(0.5, 'rgba(255,214,110,.35)'); halo.addColorStop(1, 'rgba(255,214,110,0)');
    c.fillStyle = halo; c.fillRect(sx - 40, sy - 40, 80, 80);
    c.fillStyle = '#f2c95a'; c.strokeStyle = '#a8741f'; c.lineWidth = 1.2;
    c.beginPath(); c.arc(sx, sy, 15, 0, Math.PI * 2); c.fill(); c.stroke();
    c.beginPath(); for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; c.moveTo(sx + Math.cos(a) * 18, sy + Math.sin(a) * 18); c.lineTo(sx + Math.cos(a) * 25, sy + Math.sin(a) * 25); } c.stroke();
    box(c, x + 0.42, y + 0.3, 0.5, 0.42, 1.5, 1.45, GILT);
    box(c, x + 3.16, y + 0.3, 0.5, 0.42, 1.5, 1.45, GILT);
    box(c, x + 0.84, y + 0.62, 0.5, 2.32, 1.1, 0.9, GILT);
    for (const ax of [x + 0.63, x + 3.37]) { const [lx, ly] = P(ax, y + 1.78, 1.7); c.fillStyle = '#f2cd6e'; c.beginPath(); c.arc(lx, ly, 5, 0, Math.PI * 2); c.fill(); c.strokeStyle = '#a8741f'; c.stroke(); }

    const ivory = '#f7ecd6', ivoryDk = '#cdb68e', robe = '#5b3a8c', robeLt = '#7a55b0', robeDk = '#3a2360', hem = '#f2c95a';
    const Y = (z) => P(cx, y + 1.0, z);
    const [ox] = Y(0);
    const at = (dx, z) => [ox + dx, Y(z)[1]];
    const shape = (pts, fill, stroke) => { c.beginPath(); pts.forEach(([px, py], i) => (i ? c.lineTo(px, py) : c.moveTo(px, py))); c.closePath(); c.fillStyle = fill; c.fill(); if (stroke) { c.strokeStyle = stroke; c.lineWidth = 1.2; c.stroke(); } };
    const limb = (pts, w) => { c.lineJoin = 'round'; c.lineCap = 'round'; c.beginPath(); pts.forEach(([px, py], i) => (i ? c.lineTo(px, py) : c.moveTo(px, py))); c.strokeStyle = ivoryDk; c.lineWidth = w + 2; c.stroke(); c.strokeStyle = ivory; c.lineWidth = w; c.stroke(); };
    // a royal purple robe over the lap, falling to the feet, edged in gold
    const lap = [P(x + 1.05, y + 0.85, 1.45), P(x + 2.95, y + 0.85, 1.45), P(x + 3.05, y + 1.74, 1.5), P(x + 3.0, y + 1.82, 0.55), P(x + 1.05, y + 1.82, 0.55), P(x + 0.98, y + 1.74, 1.5)];
    const rg = c.createLinearGradient(lap[5][0], 0, lap[2][0], 0); rg.addColorStop(0, robeLt); rg.addColorStop(0.55, robe); rg.addColorStop(1, robeDk);
    shape(lap, rg, 'rgba(30,15,50,.7)');
    c.strokeStyle = 'rgba(25,10,45,.45)'; c.lineWidth = 1.2; c.beginPath();
    for (const u of [1.35, 1.75, 2.15, 2.55]) { const a = P(x + u, y + 1.78, 1.4), b = P(x + u + 0.05, y + 1.82, 0.62); c.moveTo(a[0], a[1]); c.quadraticCurveTo(a[0] + 4, (a[1] + b[1]) / 2, b[0], b[1]); }
    c.stroke();
    { const a = P(x + 1.05, y + 1.82, 0.62), b = P(x + 3.0, y + 1.82, 0.62); c.strokeStyle = hem; c.lineWidth = 2.4; c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke(); }
    for (const u of [1.55, 2.45]) { const [fx, fy] = P(x + u, y + 1.92, 0.52); c.fillStyle = ivory; c.strokeStyle = ivoryDk; c.lineWidth = 1; c.beginPath(); c.ellipse(fx, fy, 8, 3.6, 0, 0, Math.PI * 2); c.fill(); c.stroke(); c.strokeStyle = GOLD; c.beginPath(); c.moveTo(fx - 6, fy - 1); c.lineTo(fx + 6, fy - 1); c.stroke(); }
    // bare ivory chest, a purple mantle over the left shoulder
    shape([at(-29, 1.5), at(29, 1.5), at(37, 3.35), at(-37, 3.35)], ivory, ivoryDk);
    c.strokeStyle = 'rgba(170,140,100,.45)'; c.lineWidth = 1.2; c.beginPath();
    { const [ax, ay] = at(6, 3.0); c.moveTo(ax, ay); c.quadraticCurveTo(ax + 10, ay + 6, ax + 20, ay); const [bx2, by2] = at(10, 2.45); c.moveTo(bx2, by2); c.lineTo(bx2 + 12, by2); }
    c.stroke();
    shape([at(-37, 3.35), at(-14, 3.4), at(30, 1.55), at(-29, 1.5)], robe, 'rgba(30,15,50,.7)');
    c.strokeStyle = hem; c.lineWidth = 2.4; c.beginPath(); c.moveTo(...at(-14, 3.4)); c.lineTo(...at(30, 1.55)); c.stroke();
    // the left arm holds the sceptre topped by an eagle
    const [rx0, rTop] = at(-58, 5.25), [, rBot] = at(-58, 0.55);
    c.strokeStyle = '#a8741f'; c.lineWidth = 4.4; c.lineCap = 'round'; c.beginPath(); c.moveTo(rx0, rBot); c.lineTo(rx0, rTop); c.stroke();
    c.strokeStyle = '#f2cd6e'; c.lineWidth = 1.8; c.beginPath(); c.moveTo(rx0 - 0.8, rBot); c.lineTo(rx0 - 0.8, rTop); c.stroke();
    c.fillStyle = '#e0ad48'; c.strokeStyle = '#8a5e18'; c.lineWidth = 0.9;
    c.beginPath(); c.moveTo(rx0, rTop + 3); c.quadraticCurveTo(rx0 - 18, rTop - 8, rx0 - 22, rTop - 20); c.quadraticCurveTo(rx0 - 8, rTop - 11, rx0 - 3, rTop - 12);
    c.lineTo(rx0, rTop - 21); c.lineTo(rx0 + 4, rTop - 12); c.quadraticCurveTo(rx0 + 9, rTop - 11, rx0 + 22, rTop - 20); c.quadraticCurveTo(rx0 + 18, rTop - 8, rx0, rTop + 3); c.closePath(); c.fill(); c.stroke();
    limb([at(-31, 3.2), at(-50, 2.5), at(-58, 3.25)], 11);
    // the right arm rests forward, holding a blazing thunderbolt
    limb([at(31, 3.2), at(42, 2.25), at(64, 2.4)], 11);
    const [tx, ty] = at(70, 2.5);
    const bolt = c.createRadialGradient(tx, ty, 0, tx, ty, 40); bolt.addColorStop(0, 'rgba(255,240,170,.8)'); bolt.addColorStop(1, 'rgba(255,240,170,0)');
    c.fillStyle = bolt; c.fillRect(tx - 40, ty - 40, 80, 80);
    c.fillStyle = '#ffd34d'; c.strokeStyle = '#a8741f'; c.lineWidth = 1;
    c.save(); c.translate(tx, ty); c.scale(1.45, 1.45);
    c.beginPath(); c.moveTo(2, -26); c.lineTo(-6, -6); c.lineTo(1, -6); c.lineTo(-5, 16); c.lineTo(10, -10); c.lineTo(3, -10); c.lineTo(10, -26); c.closePath(); c.fill(); c.stroke();
    c.restore();
    // head: a glory behind it, white hair and beard, an olive wreath of gold
    const [hx, hy] = at(0, 3.95);
    const gl = c.createRadialGradient(hx, hy, 8, hx, hy, 40); gl.addColorStop(0, 'rgba(255,230,150,.75)'); gl.addColorStop(1, 'rgba(255,230,150,0)');
    c.fillStyle = gl; c.fillRect(hx - 40, hy - 40, 80, 80);
    const hair = '#f1eee6', hairDk = '#b9b2a4';
    c.fillStyle = ivory; c.fillRect(hx - 5, hy + 10, 10, 9);
    c.fillStyle = hair; c.strokeStyle = hairDk; c.lineWidth = 1;
    c.beginPath(); c.ellipse(hx, hy - 2, 17, 17, 0, Math.PI * 0.9, Math.PI * 2.1); c.lineTo(hx + 16, hy + 10); c.lineTo(hx - 16, hy + 10); c.closePath(); c.fill(); c.stroke();
    c.fillStyle = ivory; c.strokeStyle = ivoryDk; c.beginPath(); c.ellipse(hx, hy + 1, 12, 14, 0, 0, Math.PI * 2); c.fill(); c.stroke();
    c.fillStyle = hair; c.strokeStyle = hairDk;
    c.beginPath(); c.moveTo(hx - 12, hy + 3); c.quadraticCurveTo(hx - 14, hy + 22, hx, hy + 30); c.quadraticCurveTo(hx + 14, hy + 22, hx + 12, hy + 3); c.quadraticCurveTo(hx + 6, hy + 8, hx + 3, hy + 7); c.lineTo(hx - 3, hy + 7); c.quadraticCurveTo(hx - 6, hy + 8, hx - 12, hy + 3); c.closePath(); c.fill(); c.stroke();
    c.beginPath(); for (const dx of [-7, -2, 3, 8]) { c.moveTo(hx + dx, hy + 12); c.quadraticCurveTo(hx + dx * 0.9 + 1, hy + 20, hx + dx * 0.5, hy + 26); } c.stroke();
    c.strokeStyle = hairDk; c.lineWidth = 2; c.beginPath(); c.moveTo(hx - 6, hy + 7); c.quadraticCurveTo(hx, hy + 5, hx + 6, hy + 7); c.stroke();           // moustache
    c.fillStyle = '#2f2418'; for (const dx of [-4.5, 4.5]) { c.beginPath(); c.ellipse(hx + dx, hy - 1, 1.6, 1.1, 0, 0, Math.PI * 2); c.fill(); }
    c.strokeStyle = hairDk; c.lineWidth = 1.6; c.beginPath(); c.moveTo(hx - 8, hy - 5); c.lineTo(hx - 2, hy - 5.8); c.moveTo(hx + 2, hy - 5.8); c.lineTo(hx + 8, hy - 5); c.stroke();
    c.strokeStyle = ivoryDk; c.lineWidth = 1; c.beginPath(); c.moveTo(hx, hy - 3); c.lineTo(hx - 1.5, hy + 3); c.lineTo(hx + 1, hy + 3.5); c.stroke();
    c.fillStyle = '#e8b84a'; c.strokeStyle = '#a8741f'; c.lineWidth = 0.6;
    for (let i = 0; i < 11; i++) { const a = Math.PI * (1.02 + i * 0.096); c.beginPath(); c.ellipse(hx + Math.cos(a) * 15, hy - 3 + Math.sin(a) * 13, 4, 1.8, a + Math.PI / 2, 0, Math.PI * 2); c.fill(); c.stroke(); }
  }
  // A Greek key band on a south face (plane y), from x0 to x1 at height z, h tall.
  function meanderFace(c, x0, x1, y, z, h) {
    const L = (pts) => pts.forEach(([u, v], i) => { const [px, py] = P(u, y, z + h - v * h); if (i) c.lineTo(px, py); else c.moveTo(px, py); });
    c.strokeStyle = 'rgba(176,128,46,.75)'; c.lineWidth = 1; c.beginPath();
    for (let x = x0; x + h <= x1; x += h) L([[x, 1], [x, 0], [x + h * 0.8, 0], [x + h * 0.8, 0.72], [x + h * 0.32, 0.72], [x + h * 0.32, 0.36], [x + h * 0.56, 0.36]]);
    c.stroke();
  }

  // Marble altar with an undying golden flame.
  function drawAltar(c, o) {
    const x = o.x, y = o.y;
    floorShadow(c, x + 0.1, y + 0.15, 1.8, 0.75, 0.12);
    box(c, x + 0.08, y + 0.12, 0, 1.84, 0.78, 0.12, MARBLE);
    box(c, x + 0.2, y + 0.2, 0.12, 1.6, 0.62, 0.62, MARBLE);
    meanderFace(c, x + 0.3, x + 1.7, y + 0.82, 0.48, 0.16);
    quad(c, [x + 0.2, y + 0.82, 0.3], [x + 1.8, y + 0.82, 0.3], [x + 1.8, y + 0.82, 0.32], [x + 0.2, y + 0.82, 0.32], GOLD, null);
    box(c, x + 0.1, y + 0.12, 0.74, 1.8, 0.78, 0.1, MARBLE);
    const [bx, by] = P(x + 1, y + 0.5, 0.84);
    c.fillStyle = '#9c7436'; c.beginPath(); c.ellipse(bx, by, 17, 7, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = GOLD; c.beginPath(); c.ellipse(bx, by - 2, 17, 7, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#3a2416'; c.beginPath(); c.ellipse(bx, by - 2, 13, 5, 0, 0, Math.PI * 2); c.fill();
    const glow = c.createRadialGradient(bx, by - 18, 0, bx, by - 18, 40); glow.addColorStop(0, 'rgba(255,214,120,.5)'); glow.addColorStop(1, 'rgba(255,214,120,0)');
    c.fillStyle = glow; c.fillRect(bx - 40, by - 58, 80, 80);
    const flame = (fx, h, w, col) => { c.fillStyle = col; c.beginPath(); c.moveTo(bx + fx - w, by - 2); c.quadraticCurveTo(bx + fx - w * 1.1, by - 2 - h * 0.5, bx + fx + w * 0.3, by - 2 - h); c.quadraticCurveTo(bx + fx + w, by - 2 - h * 0.5, bx + fx + w, by - 2); c.closePath(); c.fill(); };
    flame(-6, 22, 6, '#ff7a2a'); flame(6, 20, 6, '#ff8f2e'); flame(0, 34, 8, '#ffa733'); flame(0, 24, 5, '#ffd45a'); flame(0, 13, 3, '#fff6cf');
  }

  function drawDesk(c, o, a, t, dark, previewPixel) {
    const x = o.x, y = o.y, leg = LOOK ? LOOK.desk.leg : '#25282f';
    box(c, x + 0.12, y + 0.18, 0, 0.06, 0.7, 0.72, { base: leg, top: leg });
    box(c, x + 1.82, y + 0.18, 0, 0.06, 0.7, 0.72, { base: leg, top: leg });
    box(c, x + 0.18, y + 0.3, 0.32, 1.64, 0.03, 0.36, { base: '#3a3e49', hi: false });
    box(c, x + 0.05, y + 0.12, 0.72, 1.9, 0.8, 0.06, LOOK ? LOOK.desk : { base: '#c69a6c', top: '#dcb68c', south: '#b88c5f', east: '#a67c52', hi: 'rgba(255,240,215,.55)' });
    const pc = pcOf(a);
    if (pc === 'dual') { drawMonitor(c, x + 0.22, y, 0.76, 0.46); drawMonitor(c, x + 1.02, y, 0.76, 0.46); }
    if (pc === 'single') drawMonitor(c, x + 0.42, y, 1.16, 0.6, 0.9);
    // a laptop goes where its owner goes: drawn with the screens (drawDeskScreens), not in the static desk
    if (pc === 'laptopmon') drawMonitor(c, x + 0.22, y, 0.76, 0.46);
    if (pc === 'dual' || pc === 'single') box(c, x + 0.6, y + 0.58, 0.785, 0.8, 0.2, 0.022, { base: '#2c2f38', top: '#3a3e49' });
    if (pc !== 'laptopmon') box(c, x + 1.5, y + 0.6, 0.785, 0.1, 0.15, 0.028, { base: '#2c2f38', top: '#3a3e49' });
    cyl(c, x + 1.78, y + 0.72, 0.79, 0.07, 0.14, o.mug, shade(o.mug, 0.2));
    const pixel = previewPixel ?? foundry();
    drawDeskProps(c, o, x, y, dark, pc, pixel);
    if (pixel) {
      const lit = previewPixel || !Office.lightsOff;
      // Keep the shade inside the back panel of the desk in the 3D atlas.
      const [bx, by] = P(x + 1.82, y + 0.32, 0.8);
      c.fillStyle = '#4c2530'; c.fillRect(bx - 5, by - 2, 10, 3);
      c.fillStyle = '#e5a249'; c.fillRect(bx - 1.4, by - 23, 2.8, 22);
      poly(c, [[bx - 10, by - 20], [bx - 5, by - 30], [bx + 5, by - 30], [bx + 10, by - 20]], lit ? '#ffcc52' : '#915136', '#5c2826', 1.6);
      if (lit) {
        lightPool(c, bx, by - 17, 14, 22, '#ffb222', 0.65);
        c.fillStyle = '#ffffd3'; c.beginPath(); c.ellipse(bx, by - 19, 9, 3.2, 0, 0, Math.PI * 2); c.fill();
      }
    }
  }
  // the computer on a desk: two monitors (unset), one wide monitor, a laptop, or a laptop beside a monitor
  // each screen: x and y from the desk's corner, bottom z, width, height, side (0 = the main one's twin, 1 = the main one)
  const PC_FACES = {
    dual: [[0.22, 0.35, 0.92, 0.76, 0.46, 0], [1.02, 0.35, 0.92, 0.76, 0.46, 1]],
    single: [[0.42, 0.35, 0.9, 1.16, 0.6, 1]],
    laptop: [[0.63, 0.44, 0.83, 0.74, 0.42, 1]],
    laptopmon: [[0.22, 0.35, 0.92, 0.76, 0.46, 0], [1.1, 0.44, 0.83, 0.62, 0.36, 1]],
  };
  const PC_SCREENS = Object.fromEntries(Object.entries(PC_FACES).map(([k, l]) => [k, (x, y) => l.map(([dx, dy, z, w, h, side]) => [southFace(x + dx, y + dy, z, w, h), side])]));
  const pcOf = (a) => (a && PC_SCREENS[a.pc] ? a.pc : 'dual');
  function drawMonitor(c, mx, y, w, h, z = 0.92) {
    const cx = mx + w / 2;
    box(c, cx - 0.09, y + 0.28, 0.78, 0.18, 0.14, 0.015, { base: '#2a2d35', hi: false });
    box(c, cx - 0.035, y + 0.3, 0.79, 0.07, 0.07, z - 0.79, { base: '#2a2d35', hi: false });
    box(c, mx, y + 0.3, z, w, 0.05, h, { base: '#14161c', top: '#22252d', hi: 'rgba(255,255,255,.3)' });
  }
  // a silver laptop: the lid stands at the back (its screen faces you), the deck with the keyboard in front
  function drawLaptop(c, lx, y, w, h, z = 0.785) {
    box(c, lx + 0.01, y + 0.39, z + 0.025, w - 0.02, 0.05, h + 0.04, { base: '#c4cad2', top: '#d6dbe2', south: '#1b1d23', east: '#9aa0a9', hi: false });
    box(c, lx, y + 0.44, z, w, 0.4, 0.025, { base: '#b9bfc8', top: '#d3d8df', south: '#a9afb8', east: '#959ba4', hi: 'rgba(255,255,255,.55)' });
    const kz = z + 0.026;
    quad(c, [lx + 0.06, y + 0.49, kz], [lx + w - 0.06, y + 0.49, kz], [lx + w - 0.06, y + 0.67, kz], [lx + 0.06, y + 0.67, kz], '#30343d', null);
    c.strokeStyle = 'rgba(200,206,214,.35)'; c.lineWidth = 0.5; c.beginPath();
    for (let i = 1; i < 4; i++) { const yy = y + 0.49 + i * 0.045, a = P(lx + 0.06, yy, kz), b = P(lx + w - 0.06, yy, kz); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); }
    for (let i = 1; i < 10; i++) { const xx = lx + 0.06 + ((w - 0.12) * i) / 10, a = P(xx, y + 0.49, kz), b = P(xx, y + 0.67, kz); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); }
    c.stroke();
    quad(c, [lx + w * 0.34, y + 0.7, kz], [lx + w * 0.66, y + 0.7, kz], [lx + w * 0.66, y + 0.81, kz], [lx + w * 0.34, y + 0.81, kz], '#c7ccd4', 'rgba(120,128,140,.5)', 0.5);
  }

  const DESK_PROPS = ['plant', 'papers', 'lamp', 'headphones', 'frame', 'figure', 'bottle', 'books'];
  function drawDeskProps(c, o, x, y, dark, pc = 'dual', pixel = foundry()) {
    const h = hash(o.owner || `${x},${y}`);
    const left = DESK_PROPS[h % DESK_PROPS.length];
    const right = ['bottle', 'figure', 'frame', 'plant'][(h >> 4) % 4];
    const at = (kind, px, py) => {
      switch (kind) {
        case 'plant': { cyl(c, px, py, 0.79, 0.08, 0.1, '#f4efe6', '#6a4a32'); const [qx, qy] = P(px, py, 0.89); c.fillStyle = '#4caf6e'; for (let i = 0; i < 4; i++) { c.beginPath(); c.ellipse(qx - 4 + i * 2.6, qy - 5, 2.6, 5, -0.6 + i * 0.4, 0, Math.PI * 2); c.fill(); } return; }
        case 'papers': box(c, px - 0.12, py - 0.08, 0.79, 0.28, 0.2, 0.02, { base: '#f8f5ee' }); box(c, px - 0.1, py - 0.1, 0.81, 0.28, 0.2, 0.02, { base: '#fffdf8' }); return;
        case 'lamp': { box(c, px - 0.07, py - 0.05, 0.79, 0.14, 0.12, 0.02, { base: '#3a3550' }); const [bx, by] = P(px, py, 0.81), [, ty] = P(px, py, 1.2); c.strokeStyle = '#3a3550'; c.lineWidth = 1.6; c.beginPath(); c.moveTo(bx, by); c.lineTo(bx + 3, ty); c.lineTo(bx + 8, ty + 2); c.stroke(); c.fillStyle = dark > 0.3 ? '#ffe6a3' : '#ffc845'; c.beginPath(); c.ellipse(bx + 9, ty + 4, 5, 3, 0.4, 0, Math.PI * 2); c.fill(); return; }
        case 'headphones': { const [qx, qy] = P(px, py, 0.82); c.strokeStyle = '#2b2f40'; c.lineWidth = 2.2; c.beginPath(); c.arc(qx, qy, 6, Math.PI, 0); c.stroke(); c.fillStyle = '#ff6b81'; c.beginPath(); c.ellipse(qx - 6, qy, 2.4, 3, 0, 0, Math.PI * 2); c.fill(); c.beginPath(); c.ellipse(qx + 6, qy, 2.4, 3, 0, 0, Math.PI * 2); c.fill(); return; }
        case 'frame': { box(c, px - 0.08, py - 0.02, 0.79, 0.16, 0.04, 0.2, { base: '#c79563' }); faceRect(c, southFace(px - 0.06, py + 0.02, 0.81, 0.12, 0.16), 0, 0, 1, 1, ['#8ad0ff', '#ffc845', '#a48bff'][h % 3]); return; }
        case 'figure': { const [qx, qy] = P(px, py, 0.8); c.fillStyle = ['#ff6b81', '#2ec4b6', '#ffc845', '#6cb8ff'][h % 4]; c.beginPath(); c.ellipse(qx, qy - 4, 3, 4, 0, 0, Math.PI * 2); c.fill(); c.beginPath(); c.arc(qx, qy - 10, 3.2, 0, Math.PI * 2); c.fill(); c.strokeStyle = LINE; c.lineWidth = 0.8; c.stroke(); return; }
        case 'bottle': cyl(c, px, py, 0.79, 0.04, 0.26, 'rgba(120,200,240,.85)', '#4f8de0'); return;
        case 'books': box(c, px - 0.14, py - 0.08, 0.79, 0.28, 0.18, 0.05, { base: '#5aa8ff' }); box(c, px - 0.12, py - 0.06, 0.84, 0.24, 0.16, 0.05, { base: '#ff7a6b' }); box(c, px - 0.1, py - 0.08, 0.89, 0.22, 0.17, 0.04, { base: '#ffd166' }); return;
        default:
      }
    };
    at(pixel && left === 'lamp' ? 'books' : left, x + 0.3, y + 0.62);
    if (!pixel) at(right, x + 1.9, y + 0.42);
    if (h % 3 === 0 && pc === 'dual') { // sticky notes on the right monitor
      const F = southFace(x + 1.02, y + 0.35, 0.92, 0.76, 0.46);
      faceRect(c, F, 0.86, 0.72, 0.12, 0.2, '#ffd166'); faceRect(c, F, 0.86, 0.48, 0.12, 0.2, '#ff9ec4');
    }
  }

  function drawDeskScreens(c, o, a, t, away) {
    const pc = pcOf(a), screens = PC_SCREENS[pc](o.x, o.y), web = deskWebOf(a);
    if (pc === 'laptop' || pc === 'laptopmon') {
      if (pc === 'laptopmon') { if (web) facePicture(c, screens[0][0], web.img); else drawScreen(c, screens[0][0], t, a, 0); }
      if (away) return;   // the owner has it with them
      if (pc === 'laptop') drawLaptop(c, o.x + 0.6, o.y, 0.8, 0.42); else drawLaptop(c, o.x + 1.08, o.y, 0.66, 0.36);
      const [F, side] = screens[screens.length - 1];
      if (web && pc === 'laptop') facePicture(c, F, web.img); else drawScreen(c, F, t + side * 0.37, a, side);
      return;
    }
    screens.forEach(([F, side], i) => { if (web && !i) facePicture(c, F, web.img); else drawScreen(c, F, t + side * 0.37, a, side); });
  }
  // your own notebook standing on a table: its screen shows the app (bright while you have it open)
  function lapSpot(o) {
    if (o.type === 'desk') return { x: o.x + 0.8, y: o.y + 0.62, z: 0.785 };
    if (o.type === 'bossdesk') return { x: o.x + 0.85, y: o.y + 0.6, z: 0.8 };
    if (o.type === 'hightable') return { x: o.x + 0.85, y: o.y + 0.5, z: 1.06 };
    if (o.type === 'bistro') return { x: o.x + 0.5, y: o.y + 0.5, z: 0.76 };
    return null;
  }
  function drawMyLaptop(c, sp, open) {
    if (sp.face && sp.face !== 'N') return drawMyLaptopTurned(c, sp, open, sp.face);
    const w = 0.52, h = 0.3, lx = sp.x - w / 2, y = sp.y - 0.62;
    if (open) {
      const [gx, gy] = P(sp.x, sp.y - 0.2, sp.z + 0.2);
      const g = c.createRadialGradient(gx, gy, 0, gx, gy, 22);
      g.addColorStop(0, 'rgba(255,214,120,.38)'); g.addColorStop(1, 'rgba(255,214,120,0)');
      c.fillStyle = g; c.fillRect(gx - 22, gy - 22, 44, 44);
    }
    drawLaptop(c, lx, y, w, h, sp.z);
    const F = southFace(lx + 0.01, y + 0.44, sp.z + 0.025, w - 0.02, h + 0.04);
    faceRect(c, F, 0.07, 0.1, 0.86, 0.8, open ? '#1b2a4c' : '#0f1a2c');
    faceRect(c, F, 0.07, 0.78, 0.86, 0.12, open ? '#ffc845' : 'rgba(255,200,69,.45)');   // the app's gold bar: this one is yours
    if (open) ['#7ec8ff', '#4ee08f', '#e9eef8'].forEach((col, i) => faceRect(c, F, 0.14, 0.58 - i * 0.17, 0.28 + ((i * 3) % 4) * 0.12, 0.07, col));
  }
  // your notebook facing someone who looks S, E or W (N, the usual desk, is drawMyLaptop): the lid stands at the far edge
  // from them. Facing S or E its back is what the camera sees (silver, a small mark); facing W its screen shows on the side
  function drawMyLaptopTurned(c, sp, open, face) {
    const w = 0.52, d = 0.4, h = 0.3, t = 0.05, z = sp.z;
    const fx = face === 'E' ? 1 : face === 'W' ? -1 : 0, fy = face === 'S' ? 1 : 0;   // the way the user looks
    const rx = -fy, ry = fx;                                                          // the user's right hand
    const pt = (u, v) => [sp.x + rx * u + fx * v, sp.y + ry * u + fy * v];          // u across, v away from the user
    const aabb = (u0, u1, v0, v1) => { const a = pt(u0, v0), b = pt(u1, v1); return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])]; };
    if (open) {
      const [gx, gy] = P(...pt(0, 0.1), z + 0.2);
      const g = c.createRadialGradient(gx, gy, 0, gx, gy, 22);
      g.addColorStop(0, 'rgba(255,214,120,.38)'); g.addColorStop(1, 'rgba(255,214,120,0)');
      c.fillStyle = g; c.fillRect(gx - 22, gy - 22, 44, 44);
    }
    const lidCol = { base: '#c4cad2', top: '#d6dbe2', south: '#b9bfc8', east: '#aab0b9', hi: false };
    const [lx0, ly0, lw, ld] = aabb(-w / 2 + 0.01, w / 2 - 0.01, d / 2 - t, d / 2);
    const lid = () => box(c, lx0, ly0, z + 0.025, lw, ld, h + 0.04, lidCol);
    const far = face === 'W';   // the lid is behind the base from the camera only when the user looks W (or N)
    if (far) lid();
    const [bx0, by0, bw, bd] = aabb(-w / 2, w / 2, -d / 2, d / 2);
    box(c, bx0, by0, z, bw, bd, 0.025, { base: '#b9bfc8', top: '#d3d8df', south: '#a9afb8', east: '#959ba4', hi: 'rgba(255,255,255,.55)' });
    const kz = z + 0.026, q = (u0, u1, v0, v1, fill, st) => quad(c, [...pt(u0, v0), kz], [...pt(u1, v0), kz], [...pt(u1, v1), kz], [...pt(u0, v1), kz], fill, st || null, 0.5);
    q(-w / 2 + 0.06, w / 2 - 0.06, -0.02, d / 2 - t - 0.02, '#30343d');                   // keys
    q(-w * 0.16, w * 0.16, -d / 2 + 0.04, -0.05, '#c7ccd4', 'rgba(120,128,140,.5)');     // trackpad
    if (!far) lid();
    // the face of the lid the camera sees: the screen (user looks W: it faces east) or the back with a mark
    const vz = (v) => z + 0.025 + v * (h + 0.04);
    if (face === 'W') {
      const F = (u, v) => P(...pt(-w / 2 + 0.01 + u * (w - 0.02), d / 2 - t), vz(v));
      faceRect(c, F, 0.07, 0.1, 0.86, 0.8, open ? '#1b2a4c' : '#0f1a2c');
      faceRect(c, F, 0.07, 0.78, 0.86, 0.12, open ? '#ffc845' : 'rgba(255,200,69,.45)');
      if (open) ['#7ec8ff', '#4ee08f', '#e9eef8'].forEach((col, i) => faceRect(c, F, 0.14, 0.58 - i * 0.17, 0.28 + ((i * 3) % 4) * 0.12, 0.07, col));
    } else {
      const F = (u, v) => P(...pt(w / 2 - 0.01 - u * (w - 0.02), d / 2), vz(v));
      faceRect(c, F, 0.44, 0.42, 0.12, 0.18, open ? 'rgba(255,200,69,.9)' : 'rgba(255,200,69,.55)');   // your gold mark on the lid
    }
  }
  const hasLaptop = (a) => !!a && (a.pc === 'laptop' || a.pc === 'laptopmon');
  // the laptop in an agent's hands: closed under the arm, or (while the AI runs) held half open with its screen on;
  // sitting, on the lap: closed, or open to work on
  function drawCarriedLaptop(c, ch, L) {
    const [px, py] = PE(ch.x, ch.y, L.sit ? ch.sitZ || 0 : 0), dir = L.dir;
    if (!L.sit && !L.on) return;   // closed under the arm: drawPerson draws it (opts.tuck), in the body's frame
    // held open in front while walking: rise and fall with the steps like the body does
    const { pose } = ch.pose(), run = pose === 'run', walk = run || pose === 'walk';
    const bob = !L.sit && walk ? Math.abs(Math.sin(ch.t * (run ? 12 : 8))) * (run ? -3 : -1.2) * 1.14 : 0;
    const figure = officeFigure(ch), design = actorDesign25(ch);
    const width = design ? design.width * designScale25(figure) : figure ? FIGURE_W : 1;
    const height = design ? design.height * designScale25(figure) : figure ? FIGURE_H : 1;
    const k = (L.sit ? 1.5 : 1) * width, fx = { S: -5, E: 5, N: 5, W: -5 }[dir] * k, fy = { S: 2, E: 2, N: -2, W: -2 }[dir] * k;
    const bx = px + fx, by = py - (L.sit ? 17 : 24) * height + fy + bob, facing = dir === 'S' || dir === 'E';
    // deck
    c.fillStyle = '#b9bfc8'; c.beginPath(); c.moveTo(bx - 8, by - 1.6); c.lineTo(bx + 8, by - 1.6); c.lineTo(bx + 8, by + 1.6); c.lineTo(bx - 8, by + 1.6); c.closePath(); c.fill();
    c.fillStyle = '#959ba4'; c.fillRect(bx - 8, by + 0.6, 16, 1);
    if (!L.on) return;   // sitting, closed on the lap
    // the lid: half open while carried ("minimised"), all the way up when sitting to work
    const lh = L.half ? 6 : 10, top = by - 1.6 - lh;
    const glow = c.createRadialGradient(bx, top + lh / 2, 0, bx, top + lh / 2, 16);
    glow.addColorStop(0, 'rgba(108,184,255,.42)'); glow.addColorStop(1, 'rgba(108,184,255,0)');
    c.fillStyle = glow; c.fillRect(bx - 16, top - 10, 32, lh + 20);
    c.beginPath(); c.moveTo(bx - 8, by - 1.6); c.lineTo(bx + 8, by - 1.6); c.lineTo(bx + 7, top); c.lineTo(bx - 7, top); c.closePath();
    if (facing) {   // you see the back of the lid
      c.fillStyle = '#c4cad2'; c.fill();
      c.strokeStyle = 'rgba(140,200,255,.8)'; c.lineWidth = 0.8; c.stroke();
      c.fillStyle = 'rgba(255,255,255,.7)'; c.beginPath(); c.arc(bx, top + lh / 2, 1.3, 0, Math.PI * 2); c.fill();
    } else {        // you see its screen, past the shoulder
      c.fillStyle = '#0f1a2c'; c.fill();
      c.strokeStyle = '#8f959e'; c.lineWidth = 0.8; c.stroke();
      const cols = ['#7ec8ff', '#ffc845', '#4ee08f'];
      for (let i = 0; i < (L.half ? 2 : 3); i++) { c.fillStyle = cols[i]; c.fillRect(bx - 5, top + 1.6 + i * 2.6, 3 + ((i * 5 + (L.blink || 0)) % 7), 1.1); }
    }
  }

  // the latest edit, while it is still fresh enough to be worth showing on the desk
  const liveDiff = (a) => a && a.lastChange && a.lastChange.preview && a.lastChange.preview.length && Date.now() - a.lastChange.ts < 10 * 60000 ? a.lastChange : null;
  function drawDiffScreen(c, F, t, ch, side) {
    faceRect(c, F, 0.04, 0.07, 0.92, 0.86, '#0f1a2c', null);
    if (!side) {
      const name = ch.file.split('/').pop();
      faceText(c, F, [
        { text: clip(name, 14), y: 62, size: 44, color: '#ffc845' },
        { text: `+${ch.add}  −${ch.del}`, y: 128, size: 40, color: '#9fe8b9' },
      ]);
      return;
    }
    const lines = ch.preview.slice(-5);
    lines.forEach((l, i) => {
      const y = 0.78 - (lines.length - 1 - i) * 0.15;
      const add = l.t === '+';
      faceRect(c, F, 0.05, y - 0.02, 0.9, 0.12, add ? 'rgba(78,224,143,.16)' : 'rgba(255,107,122,.16)');
      faceRect(c, F, 0.08, y + 0.01, 0.04, 0.06, add ? '#4ee08f' : '#ff6b7a');
      faceRect(c, F, 0.16, y + 0.01, 0.08 + Math.min(1, l.s.trim().length / 44) * 0.68, 0.06, add ? '#9fe8b9' : '#ffa3ad');
    });
    if (Math.floor(t * 2) % 2) faceRect(c, F, 0.16, 0.9, 0.04, 0.05, '#ffffff');
  }

  function drawScreen(c, F, t, a, side) {
    const status = a ? a.status : 'idle';
    const act = a ? a.activity : '';
    const inner = (fill) => faceRect(c, F, 0.04, 0.07, 0.92, 0.86, fill, null);
    const monitor = a && Office.taskCam?.id === a.id && Office.taskCam.monitor;
    if (monitor) {
      const color = monitor === 'done' ? '#62e9bd' : monitor === 'failed' ? '#ff8997' : '#ffcb59';
      inner('#101d35');
      faceRect(c, F, 0.1, 0.76, 0.8, 0.05, color);
      faceText(c, F, [{ text: monitor.toUpperCase(), y: 108, size: 42, color }]);
      return;
    }
    if (a && a.meeting && !a.current) { inner('#2a3150'); faceRect(c, F, 0.3, 0.35, 0.4, 0.3, '#a48bff'); return; }
    if (status === 'error') { inner('#4a1622'); if (Math.floor(t * 2) % 2) faceRect(c, F, 0.45, 0.3, 0.1, 0.45, '#ff6b6b'); return; }
    if (status !== 'working' || !a.current) {
      inner('#2b3350');
      const u = ((t * 0.12 + side * 0.4) % 0.7) + 0.08;
      faceRect(c, F, u, 0.42, 0.14, 0.14, '#4c5f9e');
      return;
    }
    if (act === 'run') {
      // a terminal: the real command on the main screen ("Bash npm test" -> "$ npm test"), output scrolling under it
      inner('#0d1a14');
      const cmd = String(a.activityText || '').replace(/^(Bash|BashOutput)\s+/, '').replace(/^mcp__([^_]+)__/, '$1 › ');
      if (!side && cmd) {
        faceText(c, F, [{ text: `$ ${clip(cmd, 22)}${Math.floor(t * 2) % 2 ? '▌' : ''}`, y: 50, size: 30, color: '#e8f5ee' }]);
        for (let i = 0; i < 3; i++) faceRect(c, F, 0.08, 0.36 + i * 0.16, 0.2 + (hash(`r${cmd}${Math.floor(t * 2) + i}`) % 6) * 0.11, 0.06, '#4ee08f');
        return;
      }
      const off = Math.floor(t * 2);
      for (let i = 0; i < 5; i++) faceRect(c, F, 0.08, 0.8 - i * 0.15, 0.15 + (hash(`r${off + i}`) % 6) * 0.11, 0.06, i === 0 ? '#e8f5ee' : '#4ee08f');
      return;
    }
    inner(side ? '#13253f' : '#172c4a');
    if (act === 'read') {
      for (let i = 0; i < 5; i++) faceRect(c, F, 0.08, 0.8 - i * 0.15, 0.3 + (hash(`l${i}`) % 4) * 0.12, 0.05, '#7ea2d6');
      faceRect(c, F, 0.04, 0.8 - (Math.floor(t * 2) % 5) * 0.15 - 0.03, 0.92, 0.1, 'rgba(255,200,69,.35)');
      return;
    }
    if (act === 'plan') {
      for (let i = 0; i < 4; i++) { faceRect(c, F, 0.1, 0.78 - i * 0.18, 0.08, 0.1, i < Math.floor(t) % 5 ? '#4ee08f' : '#4c5f9e'); faceRect(c, F, 0.24, 0.8 - i * 0.18, 0.45, 0.05, '#9fb6d9'); }
      return;
    }
    if (act === 'think' || act === 'delegate' || act === 'talk') {
      for (let i = 0; i < Math.floor(t * 3) % 4; i++) faceRect(c, F, 0.3 + i * 0.14, 0.45, 0.08, 0.1, '#9fd3f0');
      return;
    }
    if (act === 'type' && liveDiff(a)) return drawDiffScreen(c, F, t, a.lastChange, side);
    const off = Math.floor(t * 4);
    const cols = ['#ffc845', '#7ec8ff', '#ff86b0', '#4ee08f', '#c3a6ff'];
    for (let i = 0; i < 5; i++) {
      const s = hash(`k${Math.floor((off + i) / 5) * 5 + i}${side}`);
      faceRect(c, F, 0.08 + (s % 3) * 0.06, 0.8 - i * 0.15, 0.12 + (s % 6) * 0.1, 0.06, cols[s % 5]);
    }
  }

  /* ================= actors ================= */

  // a snooker cue held at the waist, tip pointing the way the player faces
  function drawCue(c, a) {
    const [px, py] = PE(a.x, a.y, 0);
    const [vx, vy] = { N: [HX, -HY], S: [-HX, HY], E: [HX, HY], W: [-HX, -HY] }[a.dir] || [HX, HY];
    const n = Math.hypot(vx, vy), ux = vx / n, uy = vy / n;
    const hx = px + ux * 3, hy = py - 27;
    const x0 = hx - ux * 13, y0 = hy - uy * 13 - 5, x1 = hx + ux * 26, y1 = hy + uy * 26 + 4;
    const at = (f) => [x0 + (x1 - x0) * f, y0 + (y1 - y0) * f];
    const seg = (f0, f1, col, lw) => { const a0 = at(f0), a1 = at(f1); c.strokeStyle = col; c.lineWidth = lw; c.beginPath(); c.moveTo(a0[0], a0[1]); c.lineTo(a1[0], a1[1]); c.stroke(); };
    c.lineCap = 'round';
    seg(0, 1, '#d6ad74', 2.2);
    seg(0, 0.32, '#3a2416', 3);
    seg(0.95, 1, '#eef4ff', 2.2);
  }

  const CHATS = [
    ['เที่ยงนี้กินอะไรดี 🍜', 'ข้าวมันไก่ไหม', 'จัดไป!'],
    ['เมื่อคืนดูบอลไหม ⚽', 'ดูจนตีหนึ่ง 😴', 'มิน่าตาแพนด้า 555'],
    ['bug เมื่อวานแก้ได้ยัง', 'ได้แล้ว ลืม await 😅', 'คลาสสิก'],
    ['tab หรือ space?', 'space สิ', '…เราเลิกคบกัน 😤'],
    ['deploy วันศุกร์ไหม 😈', 'ไม่เอาาา 🙅'],
    ['มิ้วไปนอนไหนอีกแล้ว 🐱', 'บนโซฟาเลานจ์แน่ๆ'],
    ['กาแฟวันนี้เข้มดีนะ ☕', 'เปลี่ยนเมล็ดใหม่มั้ง'],
    ['ฝากรีวิว PR หน่อยนะ', 'ได้ เดี๋ยวดูให้ 👍'],
    ['ใครลบ node_modules 😱', 'npm install ใหม่ไป', '…รอสิบนาที 🫠'],
    ['works on my machine 🤷', 'งั้นส่งเครื่องให้ลูกค้าเลย'],
    ['เขียนเทสต์ยัง?', 'เดี๋ยวพรุ่งนี้… 🙈', 'ได้ยินทุกวัน 555'],
    ['ต้นไม้กลางออฟฟิศใครรดน้ำ 🌳', 'หุ่นดูดฝุ่นมั้ง 🤖'],
  ];
  // Lines about what is actually going on are picked over the canned ones about half the time.
  function chatScript(o, a, b) {
    const ctx = [];
    const ch = a.agent.lastChange;
    if (ch && ch.file && Date.now() - (ch.ts || 0) < 3 * 3600e3) ctx.push([`เพิ่งแก้ ${ch.file.split(/[\\/]/).pop().slice(0, 16)} ไป`, `+${ch.add || 0} บรรทัดเลยเหรอ 👀`, 'นิดเดียวเอง 😎']);
    if (a.doneUntil && a.t < a.doneUntil + 60) ctx.push(['เพิ่งปิดงานไป 🎉', 'เก่งมาก ✋']);
    if (o.player && Math.hypot(o.player.x - a.x, o.player.y - a.y) < 4) ctx.push([`${o.player.name}มา 👀`, 'ทำเป็นยุ่งไว้ 😂']);
    const h = new Date().getHours();
    if (h < 11) ctx.push(['อรุณสวัสดิ์ ☀️', 'ขอกาแฟก่อนค่อยคุย']);
    else if (h >= 17) ctx.push(['ใกล้เลิกงานแล้ว 🌆', 'อีกนิดเดียว สู้!']);
    return pick(ctx.length && Math.random() < 0.5 ? ctx : CHATS);
  }

  class Actor {
    constructor(office, look, name) {
      Object.assign(this, { o: office, look, name, x: 0, y: 0, dir: 'S', mode: 'stand', path: [], goal: null, t: Math.random() * 10, say: null, sit: false, seed: Math.floor(Math.random() * 40) });
    }
    tile() { return [Math.floor(this.x), Math.floor(this.y)]; }
    speak(text, dur, delay = 0) { this.say = { text, from: this.t + delay, until: this.t + delay + dur }; }
    seatedHigh() { return false; }
    holdsCue() { return false; }
    faceToward(p) {
      if (!p) return;
      const dx = p.x - this.x, dy = p.y - this.y;
      this.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'E' : 'W') : (dy > 0 ? 'S' : 'N');
    }
    stepPath(dt, speed) {
      let budget = speed * dt;
      while (budget > 0 && this.path.length) {
        const p = this.path[0];
        const dx = p.x - this.x, dy = p.y - this.y;
        const d = Math.hypot(dx, dy);
        if (d > 0.001) this.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'E' : 'W') : (dy > 0 ? 'S' : 'N');
        if (d <= budget) { this.x = p.x; this.y = p.y; budget -= d; this.path.shift(); }
        else { this.x += (dx / d) * budget; this.y += (dy / d) * budget; budget = 0; }
      }
    }
    pose() { return { pose: this.mode === 'walk' ? (this.running ? 'run' : 'walk') : this.sit ? 'sit' : 'stand', dir: this.dir, opts: {} }; }
    // person or robot right now: while changing (Office.setRobot) the old form until half way, then the new one
    morphAt() { const M = this.morph; if (!M) return -1; const m = (this.t - M.t0) / MORPH_DUR; if (m >= 1) { this.morph = null; return -1; } return Math.max(0, m); }
    robotForm() { const m = this.morphAt(); return m < 0 ? ROBOT : m < 0.5 ? !this.morph.to : this.morph.to; }
    // Changes whenever the drawn pixels would change; lets the renderer skip still characters.
    stateKey(q) {
      const { pose, dir, opts } = this.pose();
      let rate = 0;
      if (pose === 'walk' || pose === 'run') rate = 60;
      else if (opts.typing) rate = 20;
      else if (opts.talking || opts.wave) rate = 14;
      else if (q.breath && !REDUCED) rate = 5;
      const blink = !REDUCED && Math.floor(this.t * 10 + this.seed) % 37 === 0;
      const l = this.look;
      const m = this.morphAt();
      return `${this.robotForm() ? 'R' : ''}${m >= 0 ? 'm' + Math.floor(m * 40) : ''},${this.x.toFixed(3)},${this.y.toFixed(3)},${this.sitZ || 0},${pose},${dir},${rate ? Math.floor(this.t * rate) : 0},${blink},${this.ring},${opts.reach ? 1 : 0},${l.skin}${l.hair}${l.shirt}${l.hairStyle}${l.acc}${l.outfit || ""}${l.animal || ''}${CHAR_STYLE}${l.eyewear || ''}${l.facial || ''}${l.neck || ''}${l.extra || ''}${l.suit || ''}${l.eyes || ''}${artLookKey(l)},${this.mode},${this.holding ? this.holding.kind + this.holding.full : ''}`;
    }
    draw(c) {
      const { pose, dir, opts } = this.pose();
      let z = 0;
      if (pose === 'sit') z = this.sitZ || 0;
      const [px, py] = PE(this.x, this.y, z);
      const L = this.lapPose ? this.lapPose() : null;
      const figure = officeFigure(this);
      const design = actorDesign25(this);
      drawPerson(c, px, py, this.look, dir, pose, this.t, { ...opts, design, figure, deskProfile: (figure || design) && this.mode === 'desk', pixel: figure && !this.o.in3d(), seed: this.seed, ring: this.ring, still: !this.o.q.breath, robot: this.robotForm(), tuck: !!L && !L.sit && !L.on });
      const m = this.morphAt();
      if (m >= 0) drawMorph(c, px, py, m, glowOf(this.look.shirt));
      if (this.holding) {
        const side = (dir === 'S' || dir === 'W' ? -1 : 1) * (L && !L.sit && !L.on ? -1 : 1);
        const dx = design ? 9 * design.width * designScale25(figure) : figure ? 17 : 9;
        const dy = design ? design.height * designScale25(figure) : figure ? FIGURE_H : 1;
        drawCup(c, px + side * dx, py - (pose === 'sit' ? 21 : 26) * dy, this.holding.kind, this.holding.full);
      }
      if (this.afterDraw) this.afterDraw(c);
    }
  }

  class AgentChar extends Actor {
    constructor(office, agent) {
      super(office, agent.look, agent.name);
      this.agent = agent;
      this.id = agent.id;
      this.seat = office.world.seats[agent.id];
      if (this.seat) { this.x = this.seat.x; this.y = this.seat.y; this.mode = 'desk'; this.dir = 'N'; this.sit = true; }
      else { this.x = office.world.start.x; this.y = office.world.start.y; }
      this.timer = rand(5, 18);
      this.visits = [];
      if (workHours().off) this.leave();   // the office opens after hours: nobody is in
      this.spot = null;
      this.doneUntil = 0;
      this.waved = false;
    }
    seatedHigh() { return this.sit && this.spot && this.spot.high; }
    // home time: walk to the lift and leave; the work itself goes on (chat, tasks), only the person is out
    goHome() {
      this.visits = []; this.visiting = false; this.chatting = null;
      if (Math.random() < 0.6) this.speak(pick(['กลับบ้านละ 👋', 'เจอกันพรุ่งนี้', 'เลิกงาน! 🎉', 'บายครับ 👋']), 2.6, Math.random() * 1.5);
      const L = this.o.world.lift;
      if (!L || !this.goTo(L.x + 1, L.y, { kind: 'home' }, { x: L.x + 1.2, y: L.y + 0.5 })) this.leave();
    }
    leave() {
      this.releaseSpot();
      Object.assign(this, { away: true, mode: 'stand', sit: false, sitZ: 0, path: [], goal: null, workSpot: null, workTask: null, say: null });
    }
    comeBack() {
      const L = this.o.world.lift;
      if (L) { this.x = L.x + 1.2; this.y = L.y + 0.5; }
      Object.assign(this, { away: false, mode: 'stand', visits: [], timer: rand(0.3, 2.5) });
      this.goDesk();
    }
    holdsCue() { return this.mode === 'stand' && !!this.spot && !!this.spot.cue && !this.holding && !this.path.length && !this.carriesLaptop(); }
    carriesLaptop() { return hasLaptop(this.agent) && this.mode !== 'desk'; }
    laptopWork() { const a = this.agent; return hasLaptop(a) && a.status === 'working' && !!a.current && this.mode === 'stand' && !!this.spot && this.spot === this.workSpot; }
    lapPose() {
      if (!this.carriesLaptop()) return null;
      const { pose, dir } = this.pose(), a = this.agent, on = a.status === 'working' && !!a.current, sit = pose === 'sit';
      return { dir, sit, on, half: on && !sit, back: on && (dir === 'N' || dir === 'W'), blink: on && sit ? Math.floor(this.t * 2) % 7 : 0 };
    }
    stateKey(q) { const L = this.lapPose(); return super.stateKey(q) + (L ? `,L${L.dir}${+L.sit}${+L.on}${L.blink}` : ''); }
    // a laptop goes anywhere: a job may be done where they already sit, or on a free sofa / stool / bench (about half the jobs)
    goWork() {
      const a = this.agent;
      if (!hasLaptop(a) || !this.seat) return this.goDesk();
      if (this.workTask !== a.current) {
        this.workTask = a.current;
        const here = this.mode === 'stand' && this.spot && this.spot.sit && !this.spot.cue ? this.spot : null;
        const free = this.o.world.spots.filter((s) => s.sit && !s.cue && !s.taken);
        this.workSpot = here || (hash(String(a.current)) % 2 && free.length ? pick(free) : null);
      }
      const s = this.workSpot;
      if (!s) return this.goDesk();
      if (this.spot === s && this.mode === 'stand') return;
      if (this.mode === 'walk' && this.goal && this.goal.spot === s) return;
      if (s.taken && s.taken !== this.id) { this.workSpot = null; return this.goDesk(); }
      if (this.goTo(Math.floor(s.x), Math.floor(s.y), { kind: 'spot', spot: s, work: true }, { x: s.x, y: s.y })) { s.taken = this.id; this.spot = s; return; }
      this.workSpot = null;
      this.goDesk();
    }
    chatty() {
      const a = this.agent;
      return !REDUCED && !this.away && this.mode === 'stand' && !this.chatting && !this.visiting && !this.visits.length && !a.meeting && !(a.status === 'working' && a.current) && this.o.talkingTo !== this.id && this.t > (this.chatCool || 0);
    }
    goTo(tx, ty, goal, final) {
      const [sx, sy] = this.tile();
      const p = findPath(this.o.world, sx, sy, tx, ty);
      if (p === null) return false;
      if (final) p.push(final);
      this.releaseSpot();
      this.path = p; this.goal = goal; this.mode = 'walk'; this.sit = false; this.sitZ = 0;
      this.watching = false;
      if (!p.length) this.arrive();
      return true;
    }
    goDesk() {
      if (!this.seat) return;
      if (this.mode === 'desk' || (this.mode === 'walk' && this.goal && this.goal.kind === 'desk')) return;
      this.goTo(this.seat.tx, this.seat.ty, { kind: 'desk' }, { x: this.seat.x, y: this.seat.y });
    }
    goMeeting() {
      if (this.mode === 'meeting' || (this.mode === 'walk' && this.goal && this.goal.kind === 'meeting')) return;
      const s = this.o.meetingSeatFor(this.id);
      if (s) this.goTo(s.tx, s.ty, { kind: 'meeting', seat: s }, { x: s.x, y: s.y });
    }
    releaseSpot() { if (this.spot) { this.spot.taken = null; this.spot = null; } }
    arrive() {
      const g = this.goal || { kind: 'stand' };
      this.goal = null; this.sit = false; this.sitZ = 0;
      if (g.kind === 'home') { this.leave(); return; }
      if (g.kind === 'desk') { this.mode = 'desk'; this.dir = 'N'; this.sit = true; this.timer = rand(10, 26); if (this.holding) { this.o.putDown(this, this.o.world.surfaces.find((o) => o.type === 'desk' && o.owner === this.id)); this.holding = null; } return; }
      if (g.kind === 'meeting') { this.mode = 'meeting'; this.dir = g.seat.dir; this.sit = true; this.meetSeat = g.seat; return; }
      this.mode = 'stand';
      if (g.kind === 'spot') {
        this.spot = g.spot; g.spot.taken = this.id;
        this.dir = g.spot.dir; this.sit = !!g.spot.sit;
        this.sitZ = g.spot.high ? 0.25 : g.spot.low ? -0.25 : 0;
        this.timer = rand(7, 16);
        if (g.pool) { this.timer = 9999; this.watching = true; this.poolSpot = true; return; }   // your opponent at the table, cue in hand
        const zt = this.o.world.tiles[Math.floor(g.spot.y)] && this.o.world.tiles[Math.floor(g.spot.y)][Math.floor(g.spot.x)];
        const kind = zt && zt.zone && zt.zone.kind;
        if (g.work) { if (Math.random() < 0.5) this.speak(pick(['💻', 'ขอนั่งทำตรงนี้นะ', 'เปลี่ยนบรรยากาศหน่อย', 'ตรงนี้เงียบดี']), 2.4); return; }
        if ((kind === 'pantry' || kind === 'cafe') && !this.holding && Math.random() < 0.7) this.holding = { kind: kind === 'cafe' ? 'coffee' : pick(['coffee', 'coffee', 'water', 'soda']), full: true };
        const lines = g.spot.cue ? ['🎱', 'ลูกนี้ลงแน่', 'ดูนะ… 😎', 'พลาด! 😩', 'ต่อลูกสวย']
          : kind === 'cafe' ? ['☕', 'ลาเต้แก้วนึง', 'ขอเค้กด้วย 🍰', 'กลิ่นกาแฟหอมจัง']
          : kind === 'relax' ? ['😌', 'งีบแป๊บ 💤', 'ปลาสวยจัง 🐠', 'ชิลๆ 🎧']
          : kind === 'temple' ? ['🙏', 'ขอให้ไม่มีบั๊ก ⚡', 'ท่านซุสช่วยด้วย', 'ขอ deploy ผ่าน 🙏', 'ขอเทสต์เขียวทั้งหมด']
          : ['☕', 'กาแฟอีกแก้ว', 'พักแป๊บนะ', '😴', '🎮', 'เดี๋ยวกลับไปทำต่อ'];
        const F = FESTS[this.o.fest];
        if (Math.random() < 0.35) this.speak(F && Math.random() < 0.35 ? pick(F.hello) : pick(lines), 2.4);
        return;
      }
      if (g.kind === 'watch') { this.dir = g.face; this.watching = true; this.timer = 9999; return; }
      if (g.kind === 'bin') { this.faceToward({ x: g.o.x + 0.5, y: g.o.y + 0.5 }); this.holding = null; this.speak('♻️', 1.4); this.timer = rand(1.5, 3); return; }
      if (g.kind === 'summon') {
        if (this.o.player) this.faceToward(this.o.player);
        this.timer = 4; this.visiting = true;   // back to the desk once nobody is talking to them
        if (g.then) g.then();
        return;
      }
      if (g.kind === 'ci') {
        this.dir = g.face;
        this.speak(pick(['เทสต์พัง? 🤔', 'เอ๊ะ ของผมเหรอ…', 'เดี๋ยวดูให้', '😵 แดงเลย']), 3);
        this.timer = 5; this.visiting = true;
        return;
      }
      if (g.kind === 'visit') {
        this.dir = g.face;
        const v = this.visits[0];
        const other = this.o.chars.get(v.to);
        if (v.reason === 'report') {
          this.speak(pick(['เสร็จแล้วนะ', 'ส่งงานแล้ว', 'เรียบร้อย!']), 2.4);
          if (other) other.speak(pick(['ขอบใจ!', 'โอเค เดี๋ยวดู', 'เยี่ยม 👍']), 2.2, 0.9);
        } else {
          this.speak(pick(['ฝากงานหน่อยนะ', 'อันนี้ของเธอ', 'ช่วยทีนะ']), 2.4);
          if (other) other.speak(pick(['รับทราบ!', 'ได้เลย', 'จัดให้']), 2.2, 0.9);
        }
        this.timer = 2.8; this.visiting = true;
        return;
      }
      this.timer = rand(2.5, 6);
    }
    startVisit() {
      const v = this.visits[0];
      const s = this.o.world.seats[v.to];
      if (!s) { this.visits.shift(); return; }
      const cands = [[s.tx, s.ty + 1, 'N'], [s.tx - 1, s.ty, 'E'], [s.tx + 1, s.ty, 'W'], [s.tx - 1, s.ty + 1, 'N']]
        .filter(([x, y]) => this.o.world.block[y] && this.o.world.block[y][x] === false);
      for (const [x, y, face] of cands) if (this.goTo(x, y, { kind: 'visit', face })) return;
      this.visits.shift();
    }
    // an empty cup on your own desk goes to the nearest bin before anything else
    clearCup() {
      const o = this.o, w = o.world;
      if (this.holding || !o.cups || !w.trashes || !w.trashes.length) return false;
      const desk = w.surfaces.find((s) => s.type === 'desk' && s.owner === this.id);
      const cup = desk && o.cups.find((c) => c.o === desk && !c.full);
      if (!cup) return false;
      const bins = [...w.trashes].sort((a, b) => Math.hypot(a.x - this.x, a.y - this.y) - Math.hypot(b.x - this.x, b.y - this.y));
      for (const bin of bins) {
        const at = nearestFree(w, bin.x + (bin.w > 1 ? 1 : 0), bin.y + bin.d);
        if (!at || !this.goTo(at[0], at[1], { kind: 'bin', o: bin })) continue;
        o.cups = o.cups.filter((c) => c !== cup);
        o.cupsSave(); o.wake();
        this.holding = { kind: cup.kind, full: false };
        if (Math.random() < 0.4) this.speak(pick(['เก็บแก้วก่อน', 'หมดแก้วแล้ว', '🥤➡️🗑️']), 1.8);
        return true;
      }
      return false;
    }
    idleChoice() {
      const w = this.o.world;
      const r = Math.random();
      if (r < 0.5) {
        const free = w.spots.filter((s) => !s.taken);
        if (free.length) {
          // half the time join someone already on a break, so breaks turn into chats
          const mate = Math.random() < 0.5 && [...this.o.chars.values()].find((c) => c !== this && c.spot && c.mode === 'stand');
          const close = mate ? free.filter((s) => Math.hypot(s.x - mate.x, s.y - mate.y) < 2.6) : [];
          const s = pick(close.length ? close : free);
          if (this.goTo(Math.floor(s.x), Math.floor(s.y), { kind: 'spot', spot: s }, { x: s.x, y: s.y })) { s.taken = this.id; this.spot = s; return; }
        }
      }
      if (r < 0.82) {
        const own = this.seat ? w.walk.filter((p) => p.zone && p.zone.id === this.seat.zone) : w.walk;
        const p = pick(Math.random() < 0.5 && own.length ? own : w.walk);
        if (p && this.goTo(p.x, p.y, { kind: 'stand' }, { x: p.x + rand(0.3, 0.7), y: p.y + rand(0.3, 0.7) })) return;
      }
      this.timer = rand(6, 14);
    }
    update(dt) {
      this.t += dt;
      const a = this.agent;
      if (this.o.offHours) {
        if (!this.away && !(this.mode === 'walk' && this.goal && this.goal.kind === 'home')) this.goHome();
        if (this.mode === 'walk') { this.stepPath(dt, 2.3 * (REDUCED ? 3 : 1)); if (!this.path.length) this.arrive(); }
        return;
      }
      if (this.away) this.comeBack();
      const deskWork = a.status === 'working' && a.current;
      const talking = this.o.talkingTo === this.id;
      const near = this.o.nearId === this.id;
      if (deskWork && !this.visiting) this.goWork();
      else if (a.meeting && this.o.meeting) this.goMeeting();
      else if (this.mode === 'meeting') { this.mode = 'stand'; this.sit = false; this.goDesk(); }
      else if (this.visits.length && !this.visiting && !(this.mode === 'walk' && this.goal && this.goal.kind === 'visit')) this.startVisit();
      else if (talking && this.mode !== 'walk') {
        this.timer = Math.max(this.timer, 3);
        if (this.mode !== 'desk' && !this.sit) this.faceToward(this.o.player);
      } else if (this.mode !== 'walk') {
        this.timer -= dt;
        if (this.timer <= 0) {
          if (this.visiting) { this.visiting = false; this.visits.shift(); this.goDesk(); }
          else if (REDUCED) this.timer = 999;
          else if (this.mode === 'desk') { if (!this.clearCup()) this.idleChoice(); }
          else if (Math.random() < 0.55) this.goDesk();
          else this.idleChoice();
        }
      }
      if (near && !this.waved && !deskWork && !a.meeting && !this.chatting) {
        this.waved = true; this.waveUntil = this.t + 1.4;
        if (this.mode !== 'walk' && !this.sit) this.faceToward(this.o.player);
        const F = FESTS[this.o.fest];
        if (!talking) this.speak(F && Math.random() < 0.4 ? pick(F.hello) : pick(['👋', 'หวัดดีครับ', 'มีอะไรให้ช่วยไหม', 'ว่าไงหัวหน้า']), 1.8);
      }
      if (!near) this.waved = false;
      if (this.mode === 'walk') {
        const hurry = this.goal && this.goal.kind === 'meeting' ? 1.8 : 1;
        this.stepPath(dt, 2.1 * hurry * (REDUCED ? 3 : 1));
        if (!this.path.length) this.arrive();
      }
    }
    pose() {
      const a = this.agent;
      const speaking = this.o.meeting && this.o.meeting.status === 'live' && this.o.meeting.speaker === this.id;
      const saying = this.say && this.t < this.say.until && this.t >= this.say.from;
      if (this.mode === 'walk') return { pose: 'walk', dir: this.dir, opts: {} };
      if (this.mode === 'desk') return { pose: 'sit', dir: 'N', opts: { typing: a.status === 'working' && a.activity === 'type', reach: a.status === 'working' && a.current } };
      if (this.mode === 'meeting') return { pose: 'sit', dir: this.dir, opts: { talking: speaking } };
      if (this.laptopWork()) return { pose: 'sit', dir: this.dir, opts: { typing: a.activity === 'type', reach: true } };
      return { pose: this.sit ? 'sit' : 'stand', dir: this.dir, opts: { talking: saying, wave: this.waveUntil && this.t < this.waveUntil && !this.sit } };
    }
    draw(c) {
      const L = this.lapPose();
      if (L && L.back) drawCarriedLaptop(c, this, L);   // in front of someone facing away: behind them on screen
      super.draw(c);
      if (L && !L.back) drawCarriedLaptop(c, this, L);
      if (this.holdsCue()) drawCue(c, this);
      if (this.mode === 'desk' && this.seat && this.seat.chair) drawChairBack(c, this.seat.chair);
      if (this.mode === 'meeting' && this.meetSeat && this.meetSeat.chair.face === 'N') drawChairBack(c, this.meetSeat.chair);
    }
  }

  class PlayerChar extends Actor {
    // music playing on the PC: you wear headphones (in place of a hat) until it stops
    get look() {
      const m = this.o && this.o.music, on = !!(m && m.playing && this._look && !this._look.animal);
      if (!on) return this._look;
      if (this._phones !== this._look) { this._phones = this._look; this._phonesLook = { ...this._look, acc: 'headphones' }; }
      return this._phonesLook;
    }
    set look(v) { this._look = v; }
    constructor(office, player) {
      super(office, player.look, player.name);
      this.isPlayer = true;
      this.id = '__player';
      this.x = office.world.start.x; this.y = office.world.start.y;
      this.ring = '#ffc845';
      this.onArrive = null;
    }
    // Can a step go from tile a to tile b (neighbouring, diagonal allowed) without crossing glass or furniture?
    reach(ax, ay, bx, by) {
      const w = this.o.world;
      if (Math.abs(bx - ax) > 1 || Math.abs(by - ay) > 1) return false;
      if (ax !== bx && ay !== by) return (passable(w, ax, ay, bx, ay) && passable(w, bx, ay, bx, by)) || (passable(w, ax, ay, ax, by) && passable(w, ax, by, bx, by));
      return ax === bx && ay === by ? true : passable(w, ax, ay, bx, by);
    }
    // Is a circle of radius R at (x, y) free, as seen from where we stand now?
    freeAt(x, y) {
      const R = 0.24;
      const cx = Math.floor(this.x), cy = Math.floor(this.y);
      const tx = Math.floor(x), ty = Math.floor(y);
      if (!this.reach(cx, cy, tx, ty)) return false;
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        const qx = Math.floor(x + Math.cos(a) * R), qy = Math.floor(y + Math.sin(a) * R);
        if ((qx !== tx || qy !== ty) && !this.reach(tx, ty, qx, qy)) return false;
      }
      return true;
    }
    // Move, sliding along walls at full speed and rounding door frames and desk corners.
    slide(vx, vy) {
      if (this.freeAt(this.x + vx, this.y + vy)) { this.x += vx; this.y += vy; return true; }
      const sp = Math.hypot(vx, vy);
      const axes = [];
      if (Math.abs(vx) > 1e-6) axes.push([Math.sign(vx) * sp, 0, Math.abs(vx)]);
      if (Math.abs(vy) > 1e-6) axes.push([0, Math.sign(vy) * sp, Math.abs(vy)]);
      axes.sort((a, b) => b[2] - a[2]);
      for (const [ax, ay, k] of axes) if (k > sp * 0.25 && this.freeAt(this.x + ax, this.y + ay)) { this.x += ax; this.y += ay; return true; }
      const nx = -vy / sp, ny = vx / sp;
      for (const side of [1, -1]) {
        for (const reachOut of [0.35, 0.6]) {
          if (this.freeAt(this.x + nx * side * reachOut + vx, this.y + ny * side * reachOut + vy) && this.freeAt(this.x + nx * side * sp, this.y + ny * side * sp)) {
            this.x += nx * side * sp; this.y += ny * side * sp; return true;
          }
        }
      }
      return false;
    }
    update(dt, keys) {
      this.t += dt;
      let gx = 0, gy = 0;
      if (keys.up) { gx -= 1; gy -= 1; }
      if (keys.down) { gx += 1; gy += 1; }
      if (keys.left) { gx -= 1; gy += 1; }
      if (keys.right) { gx += 1; gy -= 1; }
      if (gx || gy) {
        if (this.seat) this.standUp();
        this.path = []; this.onArrive = null;
        const len = Math.hypot(gx, gy);
        this.running = !!keys.run;
        const sp = 3.5 * (keys.run ? 1.7 : 1) * dt;
        this.slide((gx / len) * sp, (gy / len) * sp);
        const left = this.dir === 'S' || this.dir === 'W';
        if (Math.abs(gx) !== Math.abs(gy)) this.dir = Math.abs(gx) > Math.abs(gy) ? (gx > 0 ? 'E' : 'W') : (gy > 0 ? 'S' : 'N');
        else if (gx < 0 && gy < 0) this.dir = left ? 'W' : 'N';      // up
        else if (gx > 0 && gy > 0) this.dir = left ? 'S' : 'E';      // down
        else this.dir = gx < 0 ? 'S' : 'E';                          // left / right
        this.mode = 'walk';
        return true;
      }
      this.running = false;
      if (this.path.length) {
        this.mode = 'walk';
        this.stepPath(dt, 4.2);
        if (!this.path.length) { this.mode = 'stand'; const cb = this.onArrive; this.onArrive = null; if (cb) cb(); }
        return false;
      }
      if (this.mode === 'walk') this.mode = 'stand';
      return false;
    }
    sitOn(st) {
      this.path = []; this.onArrive = null;
      this.standAt = { x: this.x, y: this.y };   // where to get up again
      if (st.out && this.o.world.block[st.out[1]] && this.o.world.block[st.out[1]][st.out[0]] === false) this.standAt = { x: st.out[0] + 0.5, y: st.out[1] + 0.5 };
      this.seat = st; this.sit = true; this.mode = 'sit';
      this.x = st.x; this.y = st.y; this.dir = st.dir;
      this.sitZ = st.high ? 0.25 : st.low ? -0.25 : 0;
      if (st.spot) st.spot.taken = '__player';
    }
    standUp() {
      if (!this.seat) return;
      if (this.seat.spot && this.seat.spot.taken === '__player') this.seat.spot.taken = null;
      this.seat = null; this.sit = false; this.sitZ = 0; this.mode = 'stand';
      if (this.standAt) { this.x = this.standAt.x; this.y = this.standAt.y; }
    }
    lying() { return !!(this.seat && this.seat.lie); }
    pose() { return this.lying() ? { pose: 'lie', dir: 'S', opts: {} } : super.pose(); }
    // your notebook in your hands: closed under the arm, held open while you use it, on your lap when you sit
    lapPose() {
      if (!this.o.laptop || !this.o.laptop.carried || this.lying()) return null;
      const { pose, dir } = this.pose(), on = this.o.laptopOpen, sit = pose === 'sit';
      return { dir, sit, on, half: on && !sit, back: on && (dir === 'N' || dir === 'W'), blink: on && sit ? Math.floor(this.t * 2) % 7 : 0 };
    }
    stateKey(q) {
      const L = this.lapPose();
      return super.stateKey(q) + (this.lying() && !REDUCED ? ',z' + Math.floor(this.t * 2) : '') + (L ? `,L${L.dir}${+L.sit}${+L.on}${L.blink}` : '');
    }
    draw(c) {
      if (this.lying()) return this.drawLying(c);
      const L = this.lapPose();
      if (L && L.back) drawCarriedLaptop(c, this, L);
      super.draw(c);
      if (L && !L.back) drawCarriedLaptop(c, this, L);
      if (this.seat && this.seat.chair && this.seat.chair.face === 'N') drawChairBack(c, this.seat.chair);
    }
    drawLying(c) {
      const b = this.seat.lie;
      const [hx, hy] = P(b.x + 0.42, this.y, 0.68), [fx, fy] = P(b.x + 1.85, this.y, 0.6);
      const dx = hx - fx, dy = hy - fy, len = Math.hypot(dx, dy);
      c.save();
      c.translate(fx, fy);
      c.rotate(Math.atan2(dx, -dy));               // the figure's "up" points along the bed to the pillow
      c.scale(len / 66, len / 66);
      drawPerson(c, 0, 0, this.look, 'S', 'stand', this.t, { seed: this.seed, still: true, noShadow: true });
      c.restore();
      drawBedCover(c, b.x, b.y);
      if (REDUCED) return;
      c.font = `600 11px ${TEXT}`;
      c.textBaseline = 'middle';
      for (let i = 0; i < 3; i++) {
        const u = (this.t * 0.5 + i / 3) % 1;
        c.fillStyle = `rgba(235,240,255,${(1 - u) * 0.85})`;
        c.fillText('z', hx + 6 + u * 14 + i * 2, hy - 18 - u * 26);
      }
    }
    walkTo(tx, ty, cb) {
      if (this.seat) this.standUp();
      const [sx, sy] = this.tile();
      const goal = nearestFree(this.o.world, tx, ty);
      if (!goal) return false;
      const p = findPath(this.o.world, sx, sy, goal[0], goal[1]);
      if (!p) return false;
      this.path = p; this.onArrive = cb || null;
      if (!p.length) { this.onArrive = null; if (cb) cb(); }
      return true;
    }
  }

  // someone from the office who came to find you in the village
  class Visitor extends Actor {
    constructor(office, agent, msg) {
      super(office, agent.look, agent.name);
      this.agent = agent; this.id = agent.id; this.msg = msg; this.state = 'come';
      const s = office.world.start;
      this.x = s.x; this.y = s.y + 0.4;
    }
    chatty() { return false; }
    update(dt) {
      this.t += dt;
      if (this.path.length) { this.mode = 'walk'; this.stepPath(dt, 2.6); if (!this.path.length) this.arrive(); return; }
      this.mode = 'stand';
      if (this.state === 'wait') { this.faceToward(this.o.player); if (this.t > this.leaveAt) this.leave(); }
    }
    arrive() {
      if (this.state === 'leave') { this.gone = true; return; }
      this.state = 'wait'; this.leaveAt = this.t + 50;
      this.faceToward(this.o.player);
      this.speak(this.msg, 9);
    }
    // walk to a free tile next to you; true when there is a way
    goToPlayer() {
      const w = this.o.world, p = this.o.player;
      const px = Math.floor(p.x), py = Math.floor(p.y);
      for (const [dx, dy] of [[0, -1], [1, 0], [-1, 0], [0, 1], [1, -1], [-1, -1], [1, 1], [-1, 1]]) {
        const x = px + dx, y = py + dy;
        if (!w.block[y] || w.block[y][x] !== false || !passable(w, px, py, x, y) && !(dx && dy)) continue;
        const path = findPath(w, Math.floor(this.x), Math.floor(this.y), x, y);
        if (path) { this.path = path; if (!path.length) this.arrive(); return true; }
      }
      return false;
    }
    leave() {
      if (this.state === 'leave') return;
      this.state = 'leave';
      const s = this.o.world.start;
      const path = findPath(this.o.world, Math.floor(this.x), Math.floor(this.y), Math.floor(s.x), Math.floor(s.y));
      if (path && path.length) this.path = path; else this.gone = true;
    }
  }

  // people of the village: gods off duty and a few islanders, strolling between the street, the plaza and the gardens
  const GOLDEN = '#d9a441';
  const VILLAGE_FOLK = [
    { id: 'zeus', name: 'ซุส', role: 'ราชาแห่งทวยเทพ', look: { skin: '#e8c29a', hair: '#eeeeee', shirt: '#f7f4ec', hairStyle: 'long', facial: 'beard', outfit: 'tee' }, robe: { color: '#f7f4ec', sash: '#6d45b8', trim: GOLDEN }, crown: 'laurel', item: 'bolt',
      lines: ['ฟ้าวันนี้ใสดีนะ ⚡', 'ทำงานหนักไป พักบ้าง', 'ใครเห็นสายฟ้าข้าไหม'] },
    { id: 'hera', name: 'เฮร่า', role: 'ราชินีแห่งโอลิมปัส', look: { skin: '#f0cfae', hair: '#3a2418', shirt: '#f6eefc', hairStyle: 'bun', extra: 'earrings', outfit: 'tee' }, robe: { color: '#f6eefc', sash: '#8e5bd6', trim: GOLDEN }, crown: 'diadem', item: 'none',
      lines: ['สวนนี้สวยดีนะจ๊ะ', 'ซุสไปไหนอีกแล้ว', 'บ้านเธอน่าอยู่จัง'] },
    { id: 'athena', name: 'อาธีน่า', role: 'เทพีแห่งปัญญา', look: { skin: '#eac7a4', hair: '#5a3a22', shirt: '#eef1f6', hairStyle: 'ponytail', outfit: 'tee' }, robe: { color: '#eef1f6', sash: '#34508f', trim: GOLDEN }, crown: 'helm', item: 'spear',
      lines: ['วางแผนดี ชนะไปครึ่งหนึ่ง', 'โค้ดสะอาดคือปัญญา', 'นกฮูกฉันหายไปไหน'] },
    { id: 'poseidon', name: 'โพไซดอน', role: 'เทพแห่งท้องทะเล', look: { skin: '#d9ad86', hair: '#7a8f99', shirt: '#e8f5f6', hairStyle: 'curly', facial: 'beard', outfit: 'tee' }, robe: { color: '#e8f5f6', sash: '#1f8aa3', trim: '#7fd6e6' }, crown: 'coral', item: 'trident',
      lines: ['คิดถึงทะเลจัง 🌊', 'น้ำพุนี่ข้าทำเอง', 'คลื่นวันนี้กำลังดี'] },
    { id: 'hermes', name: 'เฮอร์มีส', role: 'เทพผู้ส่งสาร', look: { skin: '#e3b88f', hair: '#c98a3b', shirt: '#f4efe2', hairStyle: 'messy', outfit: 'tee' }, robe: { color: '#f4efe2', sash: '#e09a2c', trim: GOLDEN, short: true }, crown: 'wings', item: 'caduceus', fast: true,
      lines: ['มีพัสดุมาส่ง! 📦', 'รีบนะ ส่งอีกสิบที่', 'เร็วกว่านี้ไม่มีแล้ว'] },
    { id: 'apollo', name: 'อพอลโล', role: 'เทพแห่งดนตรีและแสงอาทิตย์', look: { skin: '#efc9a0', hair: '#f0c75e', shirt: '#fffaf0', hairStyle: 'curly', outfit: 'tee' }, robe: { color: '#fffaf0', sash: '#f2b134', trim: GOLDEN }, crown: 'laurel', item: 'lyre',
      lines: ['♪ ลาลา~', 'แดดดีแบบนี้ แต่งเพลงได้', 'ใครอยากฟังพิณบ้าง'] },
    { id: 'aphrodite', name: 'อะโฟรไดท์', role: 'เทพีแห่งความรัก', look: { skin: '#f5d3b8', hair: '#f3c36b', shirt: '#ffeef4', hairStyle: 'long', extra: 'earrings', outfit: 'tee' }, robe: { color: '#ffeef4', sash: '#e8559c', trim: GOLDEN }, crown: 'flowers', item: 'none',
      lines: ['เฟื่องฟ้าบานสวยจัง 🌸', 'วันนี้ดูดีนะ', 'ความรักอยู่รอบตัว'] },
    { id: 'dionysus', name: 'ไดโอนีซัส', role: 'เทพแห่งไวน์และงานรื่นเริง', look: { skin: '#e2b58c', hair: '#3a2a4a', shirt: '#f3ecff', hairStyle: 'curly', facial: 'stubble', outfit: 'tee' }, robe: { color: '#f3ecff', sash: '#6b2d82', trim: '#b98be0' }, crown: 'ivy', item: 'cup',
      lines: ['ใครรับไวน์สักแก้ว 🍷', 'คืนนี้ปาร์ตี้ที่น้ำพุ', 'องุ่นปีนี้หวานมาก'] },
  ];
  const MERCHANT = { id: 'merchant', name: 'เฮอร์มีส', role: 'พ่อค้า · ร้าน plugin', look: { skin: '#e3b88f', hair: '#c98a3b', shirt: '#f4efe2', hairStyle: 'messy', outfit: 'tee' }, robe: { color: '#f4efe2', sash: '#e09a2c', trim: '#d9a441', short: true }, crown: 'wings', item: 'caduceus',
    stay: { x: 24.6, y: 3.45, dir: 'S' }, lines: ['มีของใหม่มาลง!', 'skill ดีๆ ฟรีทั้งร้าน', 'กด E ดูของได้เลย', 'ติดแล้วปิดได้ ไม่กิน token'], greet: ['แวะดูของก่อนสิ', 'สวัสดีหัวหน้า ของใหม่มาแล้ว'] };
  const ISLANDERS = [
    { id: 'baker', name: 'ป้าเอเลนี', role: 'ร้านขนมปัง', look: { skin: '#e8c4a0', hair: '#9a9a9a', shirt: '#2f6fb3', hairStyle: 'bun', outfit: 'sweater', neck: 'scarf' }, item: 'basket', lines: ['ขนมปังอบใหม่ๆ จ้า', 'อรุณสวัสดิ์จ้ะ', 'อากาศดีจังเลย'] },
    { id: 'fisher', name: 'ลุงนิโคส', role: 'ชาวประมง', look: { skin: '#c99a72', hair: '#e6e6e6', shirt: '#f4f1ea', hairStyle: 'crew', facial: 'mustache', acc: 'cap', outfit: 'shirt' }, item: 'none', lines: ['ปลาวันนี้ตัวโต', 'เมฆหนาแบบนี้ ลมแรงแน่', 'ไปทะเลเมฆมาแล้ว'] },
    { id: 'kid', name: 'ยานนิส', role: 'เด็กข้างบ้าน', look: { skin: '#e9c19b', hair: '#3b2a1f', shirt: '#ffc845', hairStyle: 'messy', outfit: 'tee' }, item: 'none', fast: true, lines: ['เล่นด้วยกันไหม!', 'ผมเห็นเฮอร์มีสวิ่งผ่าน', 'น้ำพุนี่เย็นสบาย'] },
  ];
  const GREET = ['สวัสดีหัวหน้า', 'กลับบ้านแล้วเหรอ', 'แวะมาเที่ยวเหรอ', 'ทำงานเหนื่อยไหม'];
  // where the village folk may stop: anywhere public, not in your house nor on the path at your door
  const folkSpots = (w) => w.walk.filter((t) => (!t.zone || t.zone.kind !== 'home') && w.tiles[t.y][t.x].floor !== 'path');
  class VillageFolk extends Actor {
    constructor(office, def) {
      super(office, { shirt: '#5b8def', hair: '#2b1d18', skin: '#f2c9a3', hairStyle: 'short', acc: 'none', ...def.look }, def.name);
      this.def = def; this.id = '__npc_' + def.id; this.npc = true;
      this.agent = { role: def.role, status: 'idle' };   // enough for the name tag
      const p0 = def.stay || pick(folkSpots(office.world));
      this.x = def.stay ? p0.x : p0.x + 0.5; this.y = def.stay ? p0.y : p0.y + 0.5;
      if (def.stay) this.dir = def.stay.dir;
      this.timer = rand(1, 6); this.chatCool = rand(4, 12); this.greetAt = 0;
      this.dir = pick(['N', 'E', 'S', 'W']);
    }
    update(dt) {
      this.t += dt;
      this.running = !!this.def.fast && this.path.length > 0;
      if (this.path.length) { this.mode = 'walk'; this.stepPath(dt, this.def.fast ? 3.3 : 1.55); if (!this.path.length) this.arrive(); return; }
      this.mode = 'stand';
      const p = this.o.player;
      if (p && this.t > this.greetAt && Math.hypot(p.x - this.x, p.y - this.y) < 2.2) { this.faceToward(p); this.speak(pick(this.def.greet || GREET), 3.5); this.greetAt = this.t + 60; }
      if ((this.timer -= dt) > 0) return;
      if (this.def.stay) {   // the shopkeeper stays at the stall and calls out now and then
        this.dir = p && Math.hypot(p.x - this.x, p.y - this.y) < 3 ? (p.x > this.x ? 'E' : 'S') : this.def.stay.dir;
        if (Math.random() < 0.4) this.speak(pick(this.def.lines), 3.5);
        this.timer = rand(8, 16);
        return;
      }
      this.wander();
    }
    arrive() {
      this.timer = rand(3, 9);
      if (this.t > this.chatCool && Math.random() < 0.35) { this.speak(pick(this.def.lines), 4); this.chatCool = this.t + rand(14, 30); }
    }
    // somewhere public (not inside your house): the fountain, a friend, the crossing, anywhere on the street
    wander() {
      const w = this.o.world;
      let t = pick(folkSpots(w));
      const friends = this.o.critters.filter((c) => c !== this && c.npc);
      if (Math.random() < 0.3 && friends.length) { const f = pick(friends); t = { x: Math.floor(f.x) + pick([-1, 1]), y: Math.floor(f.y) }; }
      if (!w.block[t.y] || w.block[t.y][t.x] !== false || (w.tiles[t.y][t.x].zone || {}).kind === 'home' || w.tiles[t.y][t.x].floor === 'path') { this.timer = 1; return; }
      const path = findPath(w, Math.floor(this.x), Math.floor(this.y), t.x, t.y);
      if (path && path.length) this.path = path.slice(0, 40); else this.timer = 1.5;
    }
    draw(c) {
      const { pose, dir } = this.pose();
      const [px, py] = PE(this.x, this.y, 0);
      drawPerson(c, px, py, this.look, dir, pose, this.t, { seed: this.seed, still: !this.o.q.breath, robe: this.def.robe, pants: this.def.robe ? (this.def.robe.short ? this.look.skin : this.def.robe.color) : undefined });
      drawFolkGear(c, px, py, this, pose, dir);
    }
  }
  // crowns and the things they carry, in the same frame drawPerson uses (person units, flipped to their facing)
  function drawFolkGear(c, px, py, a, pose, dir) {
    const d = a.def;
    if ((!d.crown || d.crown === 'none') && (!d.item || d.item === 'none')) return;
    const running = pose === 'run', walking = pose === 'walk' || running;
    const phase = a.t * (running ? 12 : 8), swing = walking ? Math.sin(phase) : 0;
    const bob = walking ? Math.abs(Math.sin(phase)) * (running ? -3 : -1.2) : 0;
    const flip = dir === 'S' || dir === 'W', front = dir === 'S' || dir === 'E';
    c.save();
    c.translate(px, py); c.scale(1.14, 1.14);
    if (flip) c.scale(-1, 1);
    c.translate(0, bob);
    if (running) c.transform(1, 0, -0.16, 1, 0, 0);
    const T = -43, hy = T - 8.6;
    const hx = 7.4 + (walking && !running ? -swing * 3.2 : 0), hh = T + 18.6;
    c.lineCap = 'round'; c.lineJoin = 'round';
    const leaf = (x, y, rot, col, rx = 1.7, ry = 0.8) => { c.save(); c.translate(x, y); c.rotate(rot); c.fillStyle = col; c.beginPath(); c.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2); c.fill(); c.restore(); };
    // things held in the hand at their side
    switch (d.item) {
      case 'bolt': {
        c.fillStyle = '#ffd34d'; c.strokeStyle = '#b8860b'; c.lineWidth = 0.6;
        c.beginPath(); c.moveTo(hx - 1, hh + 1); c.lineTo(hx + 3, hh - 10); c.lineTo(hx + 0.5, hh - 10); c.lineTo(hx + 4.5, hh - 22); c.lineTo(hx - 0.5, hh - 9); c.lineTo(hx + 2, hh - 9); c.closePath(); c.fill(); c.stroke();
        break;
      }
      case 'trident': {
        c.strokeStyle = '#c9a227'; c.lineWidth = 1.3;
        c.beginPath(); c.moveTo(hx, hh + 20); c.lineTo(hx, hh - 34); c.stroke();
        c.beginPath(); c.moveTo(hx - 3.2, hh - 32); c.lineTo(hx - 3.2, hh - 39); c.moveTo(hx + 3.2, hh - 32); c.lineTo(hx + 3.2, hh - 39); c.moveTo(hx - 3.2, hh - 32); c.lineTo(hx + 3.2, hh - 32); c.moveTo(hx, hh - 34); c.lineTo(hx, hh - 41); c.stroke();
        break;
      }
      case 'spear': {
        c.strokeStyle = '#8a5a34'; c.lineWidth = 1.1; c.beginPath(); c.moveTo(hx, hh + 20); c.lineTo(hx, hh - 36); c.stroke();
        c.fillStyle = '#c08a3e'; c.beginPath(); c.moveTo(hx, hh - 42); c.lineTo(hx + 1.6, hh - 36); c.lineTo(hx - 1.6, hh - 36); c.closePath(); c.fill();
        if (front) { c.fillStyle = '#c08a3e'; c.beginPath(); c.ellipse(-8.5, T + 13, 5.4, 6.2, 0, 0, Math.PI * 2); c.fill(); c.strokeStyle = '#8a5e22'; c.lineWidth = 0.8; c.stroke(); c.fillStyle = '#e8c27a'; c.beginPath(); c.arc(-8.5, T + 13, 1.8, 0, Math.PI * 2); c.fill(); }
        break;
      }
      case 'caduceus': {
        c.strokeStyle = '#d9a441'; c.lineWidth = 1.1; c.beginPath(); c.moveTo(hx, hh + 8); c.lineTo(hx, hh - 22); c.stroke();
        c.strokeStyle = '#4f9a5c'; c.lineWidth = 0.7; c.beginPath();
        for (const sgn of [-1, 1]) for (let k = 0; k <= 12; k++) { const yy = hh + 4 - k * 2, xx = hx + Math.sin(k * 0.9) * 1.8 * sgn; if (k) c.lineTo(xx, yy); else c.moveTo(xx, yy); }
        c.stroke();
        leaf(hx - 2.6, hh - 22, -0.5, '#ffffff', 2.6, 1); leaf(hx + 2.6, hh - 22, 0.5, '#ffffff', 2.6, 1);
        break;
      }
      case 'lyre': {
        c.strokeStyle = '#d9a441'; c.lineWidth = 1.2;
        c.beginPath(); c.moveTo(hx - 3, hh - 10); c.quadraticCurveTo(hx - 3.6, hh, hx, hh + 1); c.quadraticCurveTo(hx + 3.6, hh, hx + 3, hh - 10); c.stroke();
        c.beginPath(); c.moveTo(hx - 3.4, hh - 9); c.lineTo(hx + 3.4, hh - 9); c.stroke();
        c.strokeStyle = 'rgba(255,255,255,.85)'; c.lineWidth = 0.35; c.beginPath(); for (const xx of [-1.5, 0, 1.5]) { c.moveTo(hx + xx, hh - 9); c.lineTo(hx + xx * 0.7, hh - 0.5); } c.stroke();
        break;
      }
      case 'cup': {
        c.fillStyle = '#c56b3e'; c.beginPath(); c.ellipse(hx, hh - 2.2, 3.2, 1.3, 0, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#6b1e3a'; c.beginPath(); c.ellipse(hx, hh - 2.6, 2.5, 0.8, 0, 0, Math.PI * 2); c.fill();
        c.strokeStyle = '#c56b3e'; c.lineWidth = 0.8; c.beginPath(); c.moveTo(hx, hh - 1); c.lineTo(hx, hh + 1.2); c.stroke();
        break;
      }
      case 'basket': {
        c.fillStyle = '#b07a3e'; rr(c, hx - 4, hh - 1, 8, 5, 1.5); c.fill();
        c.strokeStyle = '#7a5226'; c.lineWidth = 0.5; c.beginPath(); for (let k = 1; k < 4; k++) { c.moveTo(hx - 4 + k * 2, hh - 1); c.lineTo(hx - 4 + k * 2, hh + 4); } c.stroke();
        c.fillStyle = '#e3b26a'; c.beginPath(); c.ellipse(hx - 1, hh - 1.5, 3, 1.4, -0.2, 0, Math.PI * 2); c.fill();
        c.strokeStyle = '#7a5226'; c.lineWidth = 0.8; c.beginPath(); c.arc(hx, hh - 1, 4, Math.PI, 0); c.stroke();
        break;
      }
      default:
    }
    // headwear, round the head centre (head radius ≈ 6.5 x 7 here)
    switch (d.crown) {
      case 'laurel': {
        for (let i = 0; i <= 8; i++) { const ang = Math.PI * (1.02 + i * 0.12); leaf(Math.cos(ang) * 7, hy - 0.5 + Math.sin(ang) * 5.2, ang + Math.PI / 2, i % 2 ? '#e2b23c' : '#c9962a'); }
        break;
      }
      case 'diadem': {
        c.strokeStyle = '#e2b23c'; c.lineWidth = 1.4; c.beginPath(); c.ellipse(0, hy - 2.6, 6.4, 2.4, 0, Math.PI * 1.05, Math.PI * 1.95); c.stroke();
        c.fillStyle = '#e2b23c'; for (const xx of [-3.5, 0, 3.5]) { c.beginPath(); c.moveTo(xx - 1.2, hy - 4.4 - (xx ? 0 : 0.4)); c.lineTo(xx, hy - 8 - (xx ? 0 : 1.4)); c.lineTo(xx + 1.2, hy - 4.4); c.closePath(); c.fill(); }
        c.fillStyle = '#8e5bd6'; c.beginPath(); c.arc(0, hy - 6.6, 0.9, 0, Math.PI * 2); c.fill();
        break;
      }
      case 'helm': {
        c.fillStyle = '#c08a3e'; c.strokeStyle = '#7d5520'; c.lineWidth = 0.6;
        c.beginPath(); c.moveTo(-7.2, hy + 0.8); c.bezierCurveTo(-7.6, hy - 9.5, 7.6, hy - 9.5, 7.2, hy + 0.8); c.lineTo(5.4, hy - 0.6); c.lineTo(-5.4, hy - 0.6); c.closePath(); c.fill(); c.stroke();
        c.fillStyle = '#c0392b'; c.beginPath(); c.moveTo(-6, hy - 6); c.quadraticCurveTo(-1, hy - 17, 7, hy - 9); c.quadraticCurveTo(1, hy - 11.5, -6, hy - 6); c.fill();
        c.strokeStyle = 'rgba(80,10,10,.4)'; c.lineWidth = 0.4; c.beginPath(); for (let k = 0; k < 5; k++) { c.moveTo(-4 + k * 2.2, hy - 8.6 - k * 0.4); c.lineTo(-3 + k * 2.4, hy - 12.5 - k * 0.2); } c.stroke();
        break;
      }
      case 'coral': {
        c.fillStyle = '#2bb3a6';
        for (const [xx, hh2] of [[-4.5, 3.5], [-1.5, 5], [1.5, 5.5], [4.5, 3.8]]) { c.beginPath(); c.moveTo(xx - 1.1, hy - 5); c.lineTo(xx, hy - 5 - hh2); c.lineTo(xx + 1.1, hy - 5); c.closePath(); c.fill(); }
        c.strokeStyle = '#d9a441'; c.lineWidth = 1.1; c.beginPath(); c.ellipse(0, hy - 4.6, 6, 1.8, 0, Math.PI * 1.05, Math.PI * 1.95); c.stroke();
        break;
      }
      case 'wings': {
        c.fillStyle = '#b8873f'; c.beginPath(); c.ellipse(0, hy - 5.2, 8.2, 2.2, 0, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#d0a258'; c.beginPath(); c.ellipse(0, hy - 7, 4.6, 3, 0, Math.PI, 0); c.fill();
        for (const sgn of [-1, 1]) { c.fillStyle = '#ffffff'; c.beginPath(); c.moveTo(sgn * 4, hy - 7); c.quadraticCurveTo(sgn * 9, hy - 14, sgn * 10.5, hy - 9); c.quadraticCurveTo(sgn * 8, hy - 9, sgn * 4, hy - 6); c.fill(); c.strokeStyle = 'rgba(120,120,140,.5)'; c.lineWidth = 0.4; c.stroke(); }
        break;
      }
      case 'flowers': {
        for (let i = 0; i <= 6; i++) { const ang = Math.PI * (1.05 + i * 0.15); const x = Math.cos(ang) * 6.8, y = hy - 0.5 + Math.sin(ang) * 5; c.fillStyle = ['#ff8fc8', '#ffffff', '#e8559c'][i % 3]; c.beginPath(); c.arc(x, y, 1.5, 0, Math.PI * 2); c.fill(); c.fillStyle = '#ffd166'; c.beginPath(); c.arc(x, y, 0.5, 0, Math.PI * 2); c.fill(); }
        break;
      }
      case 'ivy': {
        for (let i = 0; i <= 8; i++) { const ang = Math.PI * (1.02 + i * 0.12); leaf(Math.cos(ang) * 7, hy - 0.5 + Math.sin(ang) * 5.2, ang + Math.PI / 2, i % 2 ? '#4f9a3c' : '#3b7d2e', 1.9, 1.1); }
        c.fillStyle = '#6b2d82'; for (const [xx, yy] of [[-7, hy + 1], [-8, hy + 2.8], [-6.2, hy + 2.8], [-7.2, hy + 4.4]]) { c.beginPath(); c.arc(xx, yy, 1.2, 0, Math.PI * 2); c.fill(); }
        break;
      }
      default:
    }
    c.restore();
  }
  // a handful of them each time you come down: five gods, two islanders
  function villageFolk(office) {
    const gods = VILLAGE_FOLK.filter((d) => d.id !== 'hermes').sort(() => Math.random() - 0.5).slice(0, 4);
    const folk = [...ISLANDERS].sort(() => Math.random() - 0.5).slice(0, 2);
    return [MERCHANT, ...gods, ...folk].map((d) => new VillageFolk(office, d));
  }

  /* ================= office pet + robot vacuum ================= */

  function drawCat(c, px, py, dir, mode, t, hearts) {
    c.save();
    c.translate(px, py);
    c.scale(1.3, 1.3);
    c.fillStyle = 'rgba(25,20,40,.2)';
    c.beginPath(); c.ellipse(0, 0, 11, 4, 0, 0, Math.PI * 2); c.fill();
    if (dir === 'W' || dir === 'S') c.scale(-1, 1);
    c.lineJoin = 'round'; c.lineCap = 'round';
    const body = '#f2a65a', dark = '#d07f34', light = '#fde7c8';
    const ink = () => { c.strokeStyle = INK; c.lineWidth = 1.1; c.stroke(); };
    if (mode === 'sleep') {
      c.beginPath(); c.ellipse(0, -5, 11, 6.5, 0, 0, Math.PI * 2); c.fillStyle = body; c.fill(); ink();
      c.beginPath(); c.moveTo(-9, -3); c.quadraticCurveTo(-4, 3, 8, -1); c.strokeStyle = dark; c.lineWidth = 3.4; c.stroke();
      c.beginPath(); c.arc(7, -8, 5, 0, Math.PI * 2); c.fillStyle = body; c.fill(); ink();
      c.beginPath(); c.moveTo(4, -12); c.lineTo(5, -16); c.lineTo(8, -12.5); c.closePath(); c.fillStyle = body; c.fill(); ink();
      c.strokeStyle = '#3a2430'; c.lineWidth = 1; c.beginPath(); c.moveTo(6, -8); c.lineTo(8.5, -8); c.stroke();
      for (const sx of [-5, -1, 3]) { c.strokeStyle = dark; c.lineWidth = 1.4; c.beginPath(); c.arc(sx, -9, 3, Math.PI * 1.15, Math.PI * 1.75); c.stroke(); }
    } else {
      const step = mode === 'walk' ? Math.sin(t * 12) * 1.6 : 0;
      for (const [lx, ph] of [[-6, 1], [-3, -1], [4, -1], [7, 1]]) {
        c.beginPath(); c.rect(lx - 1.3, -6, 2.6, 6 - Math.max(0, step * ph));
        c.fillStyle = body; c.fill(); ink();
      }
      const tail = mode === 'walk' ? Math.sin(t * 6) * 3 : Math.sin(t * 2) * 4;
      c.beginPath(); c.moveTo(-9, -9); c.quadraticCurveTo(-15, -14 + tail, -12, -20 + tail);
      c.strokeStyle = INK; c.lineWidth = 4.6; c.stroke(); c.strokeStyle = body; c.lineWidth = 2.8; c.stroke();
      c.beginPath(); c.ellipse(0, -9, 10, 5.5, 0, 0, Math.PI * 2); c.fillStyle = body; c.fill(); ink();
      c.beginPath(); c.ellipse(1, -7, 6, 2.6, 0, 0, Math.PI * 2); c.fillStyle = light; c.fill();
      for (const sx of [-5, -1.5, 2]) { c.strokeStyle = dark; c.lineWidth = 1.4; c.beginPath(); c.moveTo(sx, -14); c.lineTo(sx + 1, -11); c.stroke(); }
      const hy = mode === 'sit' ? -15 : -14;
      c.beginPath(); c.arc(10, hy, 5.6, 0, Math.PI * 2); c.fillStyle = body; c.fill(); ink();
      for (const [ex, ew] of [[6.4, -1], [11.6, 1]]) {
        c.beginPath(); c.moveTo(ex - 2.4, hy - 3.5); c.lineTo(ex + ew * 0.5, hy - 9); c.lineTo(ex + 2.6, hy - 3.8); c.closePath();
        c.fillStyle = body; c.fill(); ink();
      }
      c.fillStyle = '#241c2e';
      c.beginPath(); c.ellipse(11.8, hy - 0.5, 1, 1.5, 0, 0, Math.PI * 2); c.fill();
      c.beginPath(); c.ellipse(14.4, hy - 0.5, 0.9, 1.4, 0, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#ff8fa3'; c.beginPath(); c.arc(15.4, hy + 1.6, 0.9, 0, Math.PI * 2); c.fill();
    }
    c.restore();
    if (hearts) {
      for (let i = 0; i < 3; i++) {
        const k = (t * 0.8 + i / 3) % 1;
        c.globalAlpha = 1 - k;
        c.fillStyle = '#ff5a7a';
        c.font = `${9 + i}px ${EMOJI}`;
        c.fillText('❤', px - 6 + i * 7, py - 30 - k * 18);
      }
      c.globalAlpha = 1;
    }
  }

  class Cat extends Actor {
    constructor(office) {
      super(office, null, 'มิ้ว');
      this.id = '__cat';
      const lounge = office.world.zones.find((z) => z.kind === 'lounge') || office.world.zones[0];
      this.x = lounge.x + 1.5; this.y = lounge.y + 1.5;
      this.mode = 'sit'; this.timer = 4; this.heartsUntil = 0;
    }
    pickSpot() {
      const w = this.o.world;
      const r = Math.random();
      if (r < 0.35) {
        const beds = w.spots.filter((s) => (s.low || s.sofa) && !s.taken);
        if (beds.length) { const b = pick(beds); return { x: b.x + 0.25, y: b.y + 0.1, sleep: true }; }
      }
      const p = this.o.player;
      if (r < 0.5 && p && Math.hypot(p.x - this.x, p.y - this.y) < 7) return { x: p.x + 0.6, y: p.y + 0.6, greet: true };
      const free = w.walk.filter((t) => !t.zone || t.zone.kind !== 'dept');
      const t = pick(free.length ? free : w.walk);
      return { x: t.x + 0.5, y: t.y + 0.5 };
    }
    update(dt) {
      this.t += dt;
      if (this.mode === 'walk') {
        this.stepPath(dt, 1.5);
        if (!this.path.length) {
          const g = this.goal || {};
          this.mode = g.sleep ? 'sleep' : 'sit';
          this.timer = g.sleep ? rand(25, 60) : rand(5, 12);
          if (g.greet) { this.faceToward(this.o.player); this.speak('เหมียว~', 2); }
        }
        return;
      }
      if (this.t < this.heartsUntil) return;
      this.timer -= dt;
      if (this.timer > 0 || REDUCED) return;
      const g = this.pickSpot();
      const p = findPath(this.o.world, Math.floor(this.x), Math.floor(this.y), Math.floor(g.x), Math.floor(g.y));
      if (!p) { this.timer = 3; return; }
      p.push({ x: g.x, y: g.y });
      this.path = p; this.goal = g; this.mode = 'walk';
    }
    stateKey() { return `${this.x.toFixed(3)},${this.y.toFixed(3)},${this.mode},${this.dir},${Math.floor(this.t * (this.mode === 'walk' ? 30 : this.t < this.heartsUntil ? 20 : 3))}`; }
    draw(c) { const [px, py] = PE(this.x, this.y); drawCat(c, px, py, this.dir, this.mode, this.t, this.t < this.heartsUntil); }
  }

  class Vacuum extends Actor {
    constructor(office) {
      super(office, null, 'robot');
      this.id = '__vacuum';
      const cy = office.world.corridors[0] != null ? office.world.corridors[0] : 0;
      this.x = 1.5; this.y = cy + 0.5;
      if (office.world.ring) { this.x = office.world.start.x; this.y = office.world.start.y; } this.timer = 2; this.mode = 'stand';
    }
    update(dt) {
      this.t += dt;
      if (this.path.length) { this.stepPath(dt, 0.9); return; }
      this.timer -= dt;
      if (this.timer > 0 || REDUCED) return;
      const w = this.o.world;
      const cands = w.walk.filter((t) => !t.zone);
      const t = pick(cands.length ? cands : w.walk);
      const p = t && findPath(w, Math.floor(this.x), Math.floor(this.y), t.x, t.y);
      if (p && p.length < 30) this.path = p;
      this.timer = rand(3, 9);
    }
    stateKey() { return `${this.x.toFixed(3)},${this.y.toFixed(3)},${Math.floor(this.t * 2)}`; }
    draw(c) {
      cyl(c, this.x, this.y, 0, 0.2, 0.07, '#2b2f40', '#3f4560');
      floorEllipse(c, this.x, this.y, 0.11, '#556083', 0.071);
      const [px, py] = PE(this.x, this.y, 0.075);
      c.fillStyle = Math.floor(this.t * 2) % 2 ? '#2ee6a8' : '#1a6b52';
      c.beginPath(); c.arc(px + 4, py - 1, 1.3, 0, Math.PI * 2); c.fill();
    }
  }

  Office.spotTaken = function (x, y) { return this.world.spots.some((s) => s.taken && Math.abs(s.x - x) < 0.05 && Math.abs(s.y - y) < 0.05); };

  window.Office = Office;
})();
