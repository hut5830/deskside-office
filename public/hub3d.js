// The system hub in 3D: parts of the code as glowing nodes in space, imports as curved nerves with signals running along.
// app.js loads this only when the hub opens in 3D; it hands over the same layout and asks for the same state as the 2D map.
import * as THREE from '/vendor/three.module.min.js';

const SEG = 12;            // segments per curved link
const PULSES_PER = 2, MAX_PULSES = 320;

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d'), r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.18, 'rgba(255,255,255,.85)'); r.addColorStop(0.45, 'rgba(255,255,255,.22)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const escH = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// a holographic glass shell: bright at the rim (fresnel), faint scan lines drifting over it
const SHELL_VERT = `varying vec3 vN; varying vec3 vV; varying vec3 vP;
void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); vP = position; gl_Position = projectionMatrix * mv; }`;
const SHELL_FRAG = `uniform vec3 uColor; uniform float uOpacity; uniform float uTime; uniform float uBoost;
varying vec3 vN; varying vec3 vV; varying vec3 vP;
void main() {
  float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.4);
  float scan = smoothstep(0.82, 1.0, 0.5 + 0.5 * sin(vP.y * 22.0 - uTime * 2.6));
  float grid = smoothstep(0.93, 1.0, 0.5 + 0.5 * sin(atan(vP.z, vP.x) * 12.0));
  vec3 c = uColor * (0.18 + 1.9 * f + 0.55 * scan + 0.25 * grid) * uBoost;
  gl_FragColor = vec4(c, clamp((0.1 + 1.0 * f + 0.35 * scan + 0.15 * grid) * uOpacity, 0.0, 1.0));
  #include <colorspace_fragment>
}`;
const colCache = new Map();
const colorOf = (hex) => { let c = colCache.get(hex); if (!c) colCache.set(hex, (c = new THREE.Color(hex))); return c; };
const hash = (s) => { let h = 2166136261; for (const ch of String(s)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return (h >>> 0) / 4294967296; };

export function createHub3D(box, cb) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(1.5, window.devicePixelRatio || 1));
  box.appendChild(renderer.domElement);
  const labels = document.createElement('div');
  labels.className = 'h3-labels';
  box.appendChild(labels);
  // the hand cursor (camera mode): a ring that fills while you hold it on a part
  const cursorEl = document.createElement('div');
  cursorEl.className = 'h3-cursor';
  cursorEl.hidden = true;
  box.appendChild(cursorEl);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 1, 1, 6000);
  const glow = glowTexture();
  const world = new THREE.Group();
  scene.add(world);

  // a field of faint stars far away
  {
    const n = 700, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = 1600 + Math.random() * 1400, s = Math.sqrt(1 - u * u);
      pos.set([Math.cos(a) * s * r, u * r, Math.sin(a) * s * r], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    scene.add(new THREE.Points(g, new THREE.PointsMaterial({ size: 5, map: glow, color: 0x9fb8ff, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending })));
  }

  // orbit camera (no addon): drag = turn, shift / right drag = move, wheel / pinch = zoom
  const orbit = { theta: 0.6, phi: 1.15, radius: 900, target: new THREE.Vector3(), anim: null, idleAt: 0, auto: true, pend: { t: 0, p: 0, z: 0 } };
  const placeCamera = () => {
    const { theta, phi, radius, target } = orbit;
    camera.position.set(target.x + radius * Math.sin(phi) * Math.sin(theta), target.y + radius * Math.cos(phi), target.z + radius * Math.sin(phi) * Math.cos(theta));
    camera.lookAt(target);
  };

  let nodes = [], links = [], byId = new Map(), linkGeo = null, linkObj = null, pulseGeo = null, pulseObj = null, pulses = [];
  let routeObj = null, routeSig = '', routeDots = null;
  const ring = new THREE.Mesh(new THREE.RingGeometry(1, 1.12, 64), new THREE.MeshBasicMaterial({ color: 0x6ee8ff, transparent: true, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
  ring.visible = false;
  scene.add(ring);
  const rings = [];   // pulsing rings for nodes someone works on
  const raycaster = new THREE.Raycaster();
  let sig = '', running = false, raf = 0, last = 0, lastLinkKey = '';
  let getState = () => ({});

  // 3D positions: the 2D layout spread into depth, then relaxed a little in 3D
  function layout(src) {
    const out = src.nodes.map((n) => ({ ...n, p: new THREE.Vector3(n.x * 1.3, -n.y * 1.3, (hash(n.id + 'z') - 0.5) * 620), v: new THREE.Vector3(), c: new THREE.Vector3(n.cx * 1.5, -n.cy * 1.3, 0) }));
    const by = new Map(out.map((n) => [n.id, n]));
    const L = src.links.map((l) => ({ ...l, A: by.get(l.a), B: by.get(l.b) })).filter((l) => l.A && l.B);
    const d = new THREE.Vector3();
    for (let it = 0; it < 220; it++) {
      const cool = 1 - it / 220;
      for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) {
        const a = out[i], b = out[j];
        d.subVectors(b.p, a.p);
        let dist = d.length() || 1;
        const min = (a.r + b.r) * 2.6 + 70;
        const f = (26000 / (dist * dist) + (dist < min ? (min - dist) * 0.4 : 0)) / dist;
        d.multiplyScalar(f);
        a.v.sub(d); b.v.add(d);
      }
      for (const l of L) {
        d.subVectors(l.B.p, l.A.p);
        const dist = d.length() || 1, want = 150 + (l.A.r + l.B.r) * 2.4;
        d.multiplyScalar((l.api ? 0.002 : 0.009) * Math.min(3, 1 + Math.log2(l.w)) * (dist - want) / dist);
        l.A.v.add(d); l.B.v.sub(d);
      }
      for (const n of out) {
        n.v.addScaledVector(d.subVectors(n.c, n.p), 0.012);
        n.v.clampLength(0, 30);
        n.p.addScaledVector(n.v, cool);
        n.v.multiplyScalar(0.6);
      }
    }
    return { out, L };
  }

  function curvePoint(a, b, u, out) {
    // bow each nerve away from the centre so they read as arcs, not a tangle of straight lines
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, mz = (a.z + b.z) / 2;
    const len = Math.hypot(mx, my, mz) || 1, bow = a.distanceTo(b) * 0.18;
    const cx = mx + (mx / len) * bow, cy = my + (my / len) * bow + bow * 0.25, cz = mz + (mz / len) * bow;
    const iu = 1 - u;
    return out.set(iu * iu * a.x + 2 * iu * u * cx + u * u * b.x, iu * iu * a.y + 2 * iu * u * cy + u * u * b.y, iu * iu * a.z + 2 * iu * u * cz + u * u * b.z);
  }

  function setData(src) {
    const s = src.nodes.map((n) => n.id).join('|') + '#' + src.links.length;
    if (s === sig) return;
    sig = s;
    world.clear();
    for (const r of rings) scene.remove(r.mesh);
    rings.length = 0;
    labels.innerHTML = '';
    const { out, L } = layout(src);
    const core = new THREE.SphereGeometry(1, 40, 28), wireGeo = new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(1, 1)), ringGeo = new THREE.TorusGeometry(1, 0.018, 6, 96);
    const add = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
    nodes = out.map((n) => {
      const col = new THREE.Color(n.col);
      const size = 4 + n.r * 0.55;
      // each part of the code: a glass shell, a bright core, a turning lattice, and an orbit ring on the big ones
      const m = new THREE.Group();
      m.position.copy(n.p);
      const shell = new THREE.Mesh(core, new THREE.ShaderMaterial({ ...add, uniforms: { uColor: { value: col.clone() }, uOpacity: { value: 1 }, uTime: { value: 0 }, uBoost: { value: 1 } }, vertexShader: SHELL_VERT, fragmentShader: SHELL_FRAG }));
      shell.scale.setScalar(size);
      const heart = new THREE.Mesh(core, new THREE.MeshBasicMaterial({ ...add, color: col.clone().lerp(new THREE.Color('#ffffff'), 0.6) }));
      heart.scale.setScalar(size * 0.26);
      const wire = new THREE.LineSegments(wireGeo, new THREE.LineBasicMaterial({ ...add, color: col.clone(), opacity: 0.55 }));
      wire.scale.setScalar(size * 1.28);
      m.add(shell, heart, wire);
      let orbitRing = null;
      if (n.r > 13) {
        orbitRing = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ ...add, color: col.clone(), opacity: 0.7 }));
        orbitRing.scale.setScalar(size * 1.75);
        orbitRing.rotation.set(1.1 + hash(n.id + 'r') * 0.6, hash(n.id + 'q') * 3, 0);
        m.add(orbitRing);
      }
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: col, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
      halo.scale.setScalar(size * 5);
      halo.position.copy(n.p);
      const hit = new THREE.Mesh(core, new THREE.MeshBasicMaterial({ visible: false }));
      hit.scale.setScalar(size * 2.2);
      hit.position.copy(n.p);
      hit.userData.id = n.id;
      world.add(m, halo, hit);
      const label = document.createElement('div');
      label.className = 'h3-label';
      label.textContent = n.label;
      labels.appendChild(label);
      return { ...n, mesh: m, shell, heart, wire, orbitRing, halo, hit, size, col, label, ph: hash(n.id) * 6.28, spin: 0.15 + hash(n.id + 's') * 0.35 };
    });
    byId = new Map(nodes.map((n) => [n.id, n]));
    links = L.map((l) => ({ ...l, A: byId.get(l.a), B: byId.get(l.b), seed: hash(l.a + l.b) })).filter((l) => l.A && l.B);
    // all nerves in one geometry; colours carry alpha so a selection can dim the rest
    const pos = new Float32Array(links.length * SEG * 2 * 3), colr = new Float32Array(links.length * SEG * 2 * 4);
    const p0 = new THREE.Vector3(), p1 = new THREE.Vector3();
    links.forEach((l, k) => {
      const ca = new THREE.Color(l.api ? '#ffc845' : l.A.col), cbb = new THREE.Color(l.api ? '#ffc845' : l.B.col);
      for (let s2 = 0; s2 < SEG; s2++) {
        curvePoint(l.A.p, l.B.p, s2 / SEG, p0); curvePoint(l.A.p, l.B.p, (s2 + 1) / SEG, p1);
        const o = (k * SEG + s2) * 2;
        pos.set([p0.x, p0.y, p0.z, p1.x, p1.y, p1.z], o * 3);
        const c0 = ca.clone().lerp(cbb, s2 / SEG), c1 = ca.clone().lerp(cbb, (s2 + 1) / SEG);
        colr.set([c0.r, c0.g, c0.b, 0.3, c1.r, c1.g, c1.b, 0.3], o * 4);
      }
    });
    linkGeo = new THREE.BufferGeometry();
    linkGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    linkGeo.setAttribute('color', new THREE.BufferAttribute(colr, 4));
    linkObj = new THREE.LineSegments(linkGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    world.add(linkObj);
    lastLinkKey = '';
    // signals running along the nerves
    pulses = [];
    for (const l of links) for (let i = 0; i < Math.min(PULSES_PER, 1 + Math.floor(Math.log2(l.w))); i++) if (pulses.length < MAX_PULSES) pulses.push({ l, off: i / PULSES_PER });
    pulseGeo = new THREE.BufferGeometry();
    pulseGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pulses.length * 3), 3));
    pulseGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(pulses.length * 3), 3));
    pulseObj = new THREE.Points(pulseGeo, new THREE.PointsMaterial({ size: 14, map: glow, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    world.add(pulseObj);
    // a label for each system (api, web …) at its cluster
    const groups = new Map();
    for (const n of nodes) { if (!groups.has(n.pkg)) groups.set(n.pkg, []); groups.get(n.pkg).push(n); }
    for (const [pkg, ns] of groups) {
      if (groups.size < 2) break;
      const c = ns.reduce((v, n) => v.add(n.p), new THREE.Vector3()).multiplyScalar(1 / ns.length);
      const top = Math.max(...ns.map((n) => n.p.y + n.size * 2)) + 40;
      const el = document.createElement('div');
      el.className = 'h3-label pkg';
      el.textContent = pkg.split('/').pop() || pkg;
      el.style.setProperty('--c', ns[0].col);
      labels.appendChild(el);
      nodes.push({ id: '__pkg' + pkg, isPkg: true, p: new THREE.Vector3(c.x, top, c.z), label: el });
    }
    routeSig = '';
    fit(true);
  }

  function bounds() {
    const real = nodes.filter((n) => !n.isPkg);
    if (!real.length) return { c: new THREE.Vector3(), r: 300 };
    const c = real.reduce((v, n) => v.add(n.p), new THREE.Vector3()).multiplyScalar(1 / real.length);
    const r = Math.max(120, ...real.map((n) => n.p.distanceTo(c) + n.size * 2));
    return { c, r };
  }
  function fit(now) {
    const { c, r } = bounds();
    const radius = r / Math.sin((camera.fov * Math.PI) / 360) * 0.66;
    flyTo(c, radius, now);
    orbit.auto = true;
  }
  function focus(id) {
    const n = byId.get(id);
    if (!n) return;
    flyTo(n.p.clone(), Math.max(260, n.size * 22), false);
    orbit.auto = false; orbit.idleAt = performance.now();
  }
  function flyTo(target, radius, now) {
    if (now) { orbit.target.copy(target); orbit.radius = radius; orbit.anim = null; placeCamera(); return; }
    orbit.anim = { t0: performance.now(), from: { t: orbit.target.clone(), r: orbit.radius }, to: { t: target.clone(), r: radius } };
  }

  // pointer: turn, move, zoom, pick
  const ptrs = new Map();
  let drag = null;
  const el = renderer.domElement;
  el.style.touchAction = 'none';
  const ndc = (e) => { const b = el.getBoundingClientRect(); return new THREE.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1); };
  const pick = (e) => { raycaster.setFromCamera(ndc(e), camera); const hit = raycaster.intersectObjects(nodes.filter((n) => n.hit).map((n) => n.hit))[0]; return hit ? hit.object.userData.id : null; };
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  el.addEventListener('pointerdown', (e) => {
    el.setPointerCapture(e.pointerId);
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    drag = { x: e.clientX, y: e.clientY, moved: false, pan: e.shiftKey || e.button === 2, pinch: null };
    orbit.anim = null; orbit.auto = false; orbit.idleAt = performance.now();
  });
  el.addEventListener('pointermove', (e) => {
    const p = ptrs.get(e.pointerId);
    if (!p) { const id = pick(e); cb.onHover(id); el.style.cursor = id ? 'pointer' : 'grab'; return; }
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (ptrs.size === 2) {
      const [a, b] = [...ptrs.values()], dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (drag.pinch) orbit.radius = Math.max(80, Math.min(5000, orbit.radius * drag.pinch / dist));
      drag.pinch = dist; drag.moved = true;
      return;
    }
    if (Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) > 5) drag.moved = true;
    if (!drag.moved) return;
    el.style.cursor = 'grabbing';
    if (drag.pan) {
      const k = orbit.radius / 900, right = new THREE.Vector3().setFromMatrixColumn(camera.matrix, 0), up = new THREE.Vector3().setFromMatrixColumn(camera.matrix, 1);
      orbit.target.addScaledVector(right, -dx * k).addScaledVector(up, dy * k);
    } else {
      orbit.theta -= dx * 0.006;
      orbit.phi = Math.max(0.15, Math.min(Math.PI - 0.15, orbit.phi - dy * 0.006));
    }
    orbit.idleAt = performance.now();
  });
  const up = (e) => {
    if (!ptrs.has(e.pointerId)) return;
    ptrs.delete(e.pointerId);
    if (ptrs.size) return;
    if (drag && !drag.moved) cb.onPick(pick(e));
    drag = null;
    el.style.cursor = 'grab';
  };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('pointerleave', () => { if (!ptrs.size) cb.onHover(null); });
  el.addEventListener('wheel', (e) => { e.preventDefault(); orbit.radius = Math.max(80, Math.min(5000, orbit.radius * Math.exp(e.deltaY * 0.0012))); orbit.anim = null; orbit.auto = false; orbit.idleAt = performance.now(); }, { passive: false });

  let side = 0;
  function resize() {
    const w = box.clientWidth, h = box.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    renderer.domElement.style.width = w + 'px';
    renderer.domElement.style.height = h + 'px';
    // with the side panel open, the middle of the scene sits in the middle of what is left visible
    camera.aspect = (w + side) / h;
    if (side) camera.setViewOffset(w + side, h, side, 0, w, h); else camera.clearViewOffset();
    camera.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(box);

  const tmp = new THREE.Vector3(), white = new THREE.Color('#ffffff'), gold = new THREE.Color('#ffd65a');
  function frame(now) {
    raf = running ? requestAnimationFrame(frame) : 0;
    if (!running || document.hidden || !box.clientWidth) return;
    const dt = Math.min(0.05, (now - (last || now)) / 1000);
    last = now;
    const t = now / 1000, S = getState() || {};
    if ((S.side || 0) !== side) { side = S.side || 0; resize(); }
    // camera: flights, then a slow drift round when nobody touches it for a while
    if (orbit.anim) {
      const u = Math.min(1, (now - orbit.anim.t0) / 900), e = 1 - (1 - u) ** 3;
      orbit.target.lerpVectors(orbit.anim.from.t, orbit.anim.to.t, e);
      orbit.radius = orbit.anim.from.r + (orbit.anim.to.r - orbit.anim.from.r) * e;
      if (u >= 1) orbit.anim = null;
    } else if ((orbit.auto || now - orbit.idleAt > 9000) && !S.sel && !S.reduced) orbit.theta += dt * 0.07;
    { const pd = orbit.pend, k = Math.min(1, dt * 16);   // queued hand moves, eased in over a few frames
      if (pd.t || pd.p || pd.z) {
        orbit.theta -= pd.t * k; orbit.phi = Math.max(0.15, Math.min(Math.PI - 0.15, orbit.phi - pd.p * k)); orbit.radius = Math.max(80, Math.min(5000, orbit.radius * Math.exp(pd.z * k)));
        pd.t *= 1 - k; pd.p *= 1 - k; pd.z *= 1 - k;
        if (Math.abs(pd.t) + Math.abs(pd.p) + Math.abs(pd.z) < 1e-5) pd.t = pd.p = pd.z = 0;
      } }
    placeCamera();

    const focusId = S.hover || S.sel, near = S.near, match = S.match, hot = S.hot || new Map(), hits = S.hits, recent = S.recent || new Map(), ai = S.ai;
    // nodes: colour, dim, breathe; someone at work = their shirt colour and a ring
    for (const n of nodes) {
      if (n.isPkg) continue;
      const h = hot.get(n.id), dim = (near && !near.has(n.id)) || (match && !match.has(n.id));
      const found = hits && hits.get(n.id), col = h ? colorOf(h) : n.col, accent = found ? gold : col;
      const on = n.id === focusId || !!h, op = dim ? 0.14 : 1;
      const u = n.shell.material.uniforms;
      u.uColor.value.copy(col); u.uOpacity.value = op; u.uTime.value = t + n.ph; u.uBoost.value = on ? 1.5 : found ? 1.25 : 1;
      n.heart.material.color.copy(col).lerp(white, 0.4); n.heart.material.opacity = dim ? 0.15 : 1;
      n.wire.material.color.copy(accent); n.wire.material.opacity = dim ? 0.05 : on || found ? 0.9 : 0.45;
      n.wire.rotation.set(t * n.spin * 0.6 + n.ph, t * n.spin + n.ph, 0);
      if (n.orbitRing) { n.orbitRing.material.color.copy(accent); n.orbitRing.material.opacity = dim ? 0.05 : on ? 1 : 0.6; n.orbitRing.rotation.z = t * n.spin * 1.4; }
      n.halo.material.color.copy(accent);
      const breathe = 1 + Math.sin(t * 1.6 + n.ph) * 0.06;
      n.halo.material.opacity = dim ? 0.05 : (h ? 0.95 : found ? 0.85 : 0.5);
      n.halo.scale.setScalar(n.size * (h ? 8 : found ? 7 : 5) * breathe);
      n.mesh.scale.setScalar(n.id === S.sel ? 1.3 : 1);
    }
    // pulsing rings: someone working, the AI reading
    const want = [];
    for (const [id, c] of hot) want.push({ id, c, speed: 1.2 });
    if (ai && ai.busy && ai.reading) want.push({ id: ai.reading, c: '#6ee8ff', speed: 0.8 });
    while (rings.length < want.length) { const m = ring.clone(); m.material = ring.material.clone(); m.visible = true; scene.add(m); rings.push({ mesh: m }); }
    rings.forEach((r, i) => {
      const w = want[i], n = w && byId.get(w.id);
      r.mesh.visible = !!n;
      if (!n) return;
      const ph = (t * w.speed + i * 0.3) % 1;
      r.mesh.position.copy(n.p);
      r.mesh.quaternion.copy(camera.quaternion);
      r.mesh.scale.setScalar(n.size * (1.6 + ph * 4));
      r.mesh.material.color.set(w.c);
      r.mesh.material.opacity = 1 - ph;
    });
    // nerves: only what touches the focus stays bright
    const key = `${focusId}|${match ? [...match].join(',') : ''}`;
    if (linkGeo && key !== lastLinkKey) {
      lastLinkKey = key;
      const col = linkGeo.attributes.color;
      links.forEach((l, k) => {
        const lit = focusId ? l.a === focusId || l.b === focusId : true;
        const dim = (focusId && !lit) || (match && !(match.has(l.a) || match.has(l.b)));
        const a = dim ? 0.04 : focusId ? 0.9 : 0.32;
        for (let s2 = 0; s2 < SEG * 2; s2++) col.array[(k * SEG * 2 + s2) * 4 + 3] = a;
      });
      col.needsUpdate = true;
    }
    if (pulseGeo) {
      const pa = pulseGeo.attributes.position, ca = pulseGeo.attributes.color;
      pulses.forEach((p, i) => {
        const l = p.l, hl = hot.get(l.a) || hot.get(l.b);
        const dim = (focusId && l.a !== focusId && l.b !== focusId) || (match && !(match.has(l.a) || match.has(l.b)));
        const u = (t * (hl ? 0.5 : 0.16) + l.seed + p.off) % 1;
        curvePoint(l.A.p, l.B.p, u, tmp);
        pa.array.set([tmp.x, tmp.y, tmp.z], i * 3);
        const c = hl ? colorOf(hl) : l.api ? gold : white;
        const k = dim ? 0.05 : 1;
        ca.array.set([c.r * k, c.g * k, c.b * k], i * 3);
      });
      pa.needsUpdate = true; ca.needsUpdate = true;
    }
    // the route of the AI's answer: a golden thread with sparks running along it
    const path = ai && !ai.busy && ai.path && ai.path.length > 1 ? ai.path.filter((id) => byId.has(id)) : [];
    const rs = path.join('>');
    if (rs !== routeSig) {
      routeSig = rs;
      if (routeObj) { world.remove(routeObj); routeObj.geometry.dispose(); routeObj = null; }
      if (routeDots) { world.remove(routeDots); routeDots.geometry.dispose(); routeDots = null; }
      if (path.length > 1) {
        const pts = [];
        for (let i = 0; i < path.length - 1; i++) for (let s2 = 0; s2 <= 24; s2++) pts.push(curvePoint(byId.get(path[i]).p, byId.get(path[i + 1]).p, s2 / 24, new THREE.Vector3()));
        routeObj = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0xffd65a, transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending }));
        routeObj.userData.pts = pts;
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(18 * 3), 3));
        routeDots = new THREE.Points(g, new THREE.PointsMaterial({ size: 26, map: glow, color: 0xffe9a8, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
        world.add(routeObj, routeDots);
      }
    }
    if (routeDots) {
      const pts = routeObj.userData.pts, arr = routeDots.geometry.attributes.position.array;
      for (let i = 0; i < 18; i++) { const q = pts[Math.floor(((t * 0.12 + i / 18) % 1) * (pts.length - 1))]; arr.set([q.x, q.y, q.z], i * 3); }
      routeDots.geometry.attributes.position.needsUpdate = true;
    }
    renderer.render(scene, camera);
    // names on top, only where they help
    const w = box.clientWidth, h2 = box.clientHeight, steps = S.steps || new Map();
    for (const n of nodes) {
      tmp.copy(n.p).project(camera);
      const vis = tmp.z < 1 && Math.abs(tmp.x) < 1.1 && Math.abs(tmp.y) < 1.1;
      const dist = camera.position.distanceTo(n.p);
      const show = vis && (n.isPkg || n.r > 19 || dist < 340 || n.id === focusId || hot.has(n.id) || recent.has(n.id) || (hits && hits.get(n.id)) || (near && near.has(n.id)) || steps.has(n.id)) && !((near && !near.has(n.id) && !n.isPkg) || (match && !match.has(n.id) && !n.isPkg));
      if (!show) { if (n.label.style.display !== 'none') n.label.style.display = 'none'; continue; }
      n.label.style.display = '';
      const sx = (tmp.x * 0.5 + 0.5) * w, sy = (-tmp.y * 0.5 + 0.5) * h2;
      // below the sphere however close the camera is
      const pr = n.isPkg ? 0 : (n.size * 1.8 / Math.max(1, dist)) * (h2 / (2 * Math.tan((camera.fov * Math.PI) / 360)));
      n.label.style.transform = `translate(${sx.toFixed(1)}px, ${(sy + (n.isPkg ? 0 : Math.max(14, pr))).toFixed(1)}px) translate(-50%, 0)`;
      if (!n.isPkg) {
        const txt = n.label0 || (n.label0 = n.label.textContent);
        const extra = (hot.get(n.id) && S.hotName && S.hotName.get(n.id) ? ` · ${S.hotName.get(n.id)}` : '') + (hits && hits.get(n.id) ? ` · ${hits.get(n.id)} ${S.hitUnit || 'จุด'}` : '');
        const step = steps.get(n.id), rc = !hot.has(n.id) && recent.get(n.id);
        const html = (step ? `<i>${step}</i>` : '') + (rc ? `<b class="rc" style="color:${escH(rc)}">✎</b>` : '') + escH(txt + extra);
        if (n.label._h !== html) { n.label.innerHTML = html; n.label._h = html; }
        n.label.classList.toggle('on', n.id === focusId);
        n.label.style.opacity = Math.max(0.55, Math.min(1, 900 / dist)).toFixed(2);
      }
    }
  }

  // driven by the hand (camera mode): turn, zoom, point and pick at a place on screen
  const pickXY = (x, y) => { raycaster.setFromCamera(new THREE.Vector2((x / box.clientWidth) * 2 - 1, -(y / box.clientHeight) * 2 + 1), camera); const hit = raycaster.intersectObjects(nodes.filter((n) => n.hit).map((n) => n.hit))[0]; return hit ? hit.object.userData.id : null; };
  return {
    box,
    rotateBy(dx, dy) { orbit.pend.t += dx; orbit.pend.p += dy; orbit.anim = null; orbit.auto = false; orbit.idleAt = performance.now(); },
    zoomBy(f) { orbit.pend.z += Math.log(f); orbit.anim = null; orbit.auto = false; orbit.idleAt = performance.now(); },
    pickAt: pickXY,
    cursor(x, y, progress, mode) {
      if (x == null) { cursorEl.hidden = true; return; }
      cursorEl.hidden = false;
      cursorEl.className = 'h3-cursor ' + (mode || '');
      cursorEl.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      cursorEl.style.setProperty('--p', String(Math.round((progress || 0) * 100)));
    },
    setData,
    setState(fn) { getState = fn; },
    focus, fit: () => fit(false),
    start() { if (running) return; running = true; resize(); last = 0; raf = requestAnimationFrame(frame); },
    stop() { running = false; if (raf) cancelAnimationFrame(raf); raf = 0; },
    show(on) { box.hidden = !on; if (on) this.start(); else this.stop(); },
    dispose() { this.stop(); ro.disconnect(); renderer.dispose(); box.innerHTML = ''; },
  };
}
