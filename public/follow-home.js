/* After-hours Follow Task. The room is local to the viewer and never part of the office map. */
'use strict';

window.createFollowHome = function createFollowHome(host, Office) {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  let room, canvas, frame, agent, lastPaint, previousState;
  const palettes = [
    ['#d8a08a', '#774555', '#b7616a'],
    ['#a6c7ca', '#354b63', '#5e8496'],
    ['#ceb0da', '#514065', '#89639f'],
    ['#ebbf83', '#385760', '#9b695e'],
  ];
  function build() {
    host.querySelector('.ft-room-wrap').innerHTML = `
<svg class="ft-room" viewBox="0 0 800 640" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
 <defs>
  <linearGradient id="ft-home-sky" x2="0" y2="1"><stop stop-color="#131b47"/><stop offset=".55" stop-color="#3d4488"/><stop offset="1" stop-color="#a3719d"/></linearGradient>
  <linearGradient id="ft-home-board" x1=".1" x2=".6" y2="1"><stop stop-color="#ab866d"/><stop offset=".5" stop-color="#947464"/><stop offset="1" stop-color="#705446"/></linearGradient>
  <linearGradient id="ft-home-floor" x2="0" y2="1"><stop stop-color="#433f50"/><stop offset="1" stop-color="#29273e"/></linearGradient>
  <linearGradient id="ft-home-seat" x1="0" y1="0" x2=".8" y2="1"><stop stop-color="#474c65"/><stop offset="1" stop-color="#1f243b"/></linearGradient>
  <linearGradient id="ft-home-curtain"><stop stop-color="#543953"/><stop offset=".5" stop-color="#ad6374"/><stop offset="1" stop-color="#5f3d59"/></linearGradient>
  <radialGradient id="ft-home-cyan"><stop stop-color="#6bd6ff" stop-opacity=".83"/><stop offset="1" stop-color="#82b0ff" stop-opacity="0"/></radialGradient>
  <radialGradient id="ft-home-gold"><stop stop-color="#ffce7b" stop-opacity=".95"/><stop offset="1" stop-color="#ff9f55" stop-opacity="0"/></radialGradient>
  <radialGradient id="ft-home-dim"><stop offset=".52" stop-color="#070b22" stop-opacity="0"/><stop offset="1" stop-color="#080d26" stop-opacity=".26"/></radialGradient>
  <pattern id="ft-home-planks" width="288" height="92" patternUnits="userSpaceOnUse" patternTransform="matrix(1 .5 -1 .5 0 0)">
   <path d="M0 1H288M0 47H288M38 0V46M182 46V92" stroke="#161930" stroke-opacity=".6" stroke-width="2"/>
   <path d="M0 3H288M0 49H288" stroke="#bab1b2" stroke-opacity=".19" stroke-width="1"/>
   <path fill="#efaf88" opacity=".06" d="M38 3H288V45H38zM0 48H182V91H0z"/>
  </pattern>
  <pattern id="ft-home-slats" width="16" height="40" patternUnits="userSpaceOnUse"><rect width="16" height="40" fill="#634457"/><path d="M1 0V40" stroke="#462b42" stroke-width="2"/><path d="M4 0V40" stroke="#916067" stroke-width="2"/></pattern>
  <clipPath id="ft-home-windows"><path d="M322 0H800V445L322 206Z"/></clipPath>
  <g id="ft-home-plant">
   <ellipse cy="0" rx="28" ry="11" fill="#17162e" opacity=".4"/>
   <path d="M-19 -28L-15 -4Q0 7 15 -4L19 -28" fill="#9995a0"/><path d="M-19 -28L-15 -4Q-11 0 -6 0L-9 -28" fill="#706b83"/>
   <ellipse cy="-28" rx="19" ry="8" fill="#514454" stroke="#bcb8b5" stroke-width="3"/>
   <path d="M0 -29Q-35 -32 -37 -62Q-9 -65 2 -31M0 -30Q-8 -72 15 -85Q32 -59 0 -30" fill="#368376"/>
   <path d="M1 -30Q6 -67 36 -63Q39 -29 1 -30M-4 -32Q-30 -60 -15 -78Q5 -77 0 -30" fill="#4e9a83"/>
   <path d="M-2 -28Q-22 -54 -6 -61Q12 -54 4 -28" fill="#69b09b"/>
  </g>
 </defs>
 <rect width="800" height="640" fill="url(#ft-home-floor)"/>
 <rect width="800" height="640" fill="url(#ft-home-planks)"/>
 <path d="M0 0H322V206L0 367Z" fill="url(#ft-home-slats)"/>
 <path d="M0 367L322 206L800 445" fill="none" stroke="#171c35" stroke-width="15"/>
 <g clip-path="url(#ft-home-windows)">
  <rect x="319" width="481" height="450" fill="url(#ft-home-sky)"/>
  <g><g class="ft-stars" fill="#f9eeff"/>
   <circle cx="562" cy="98" r="78" fill="url(#ft-home-cyan)" opacity=".35"/>
   <path d="M575 79A24 24 0 1 0 584 111A22 22 0 0 1 575 79" fill="#ffedbd"/>
  </g>
  <g class="ft-buildings"></g>
  <path d="M590 -30L390 342H438L638 -30M690 -10L490 363H501L702 -10M902 -48L655 417H743L990 -48" fill="#aaceff" opacity=".075"/>
  <path d="M324 -5V221M469 0V300M634 0V380M789 0V460" stroke="#22283e" stroke-width="15"/>
  <path d="M331 -5V221M476 0V300M641 0V380M796 0V460" stroke="#78799a" stroke-width="2"/>
  <path d="M320 174L808 418V460L320 216Z" fill="#3a3f5a"/>
  <path d="M318 174L810 420" stroke="#8186a4" stroke-width="5"/>
 </g>
 <g>
  <path d="M315 -10H383Q365 126 391 247L319 213Z M790 -10H731Q747 238 710 409L808 456Z" fill="url(#ft-home-curtain)"/>
  <path d="M331 0Q326 90 344 225M365 0Q352 122 372 237M768 0Q777 231 744 423" stroke="#623751" stroke-width="7" fill="none"/>
  <path d="M4 50Q151 164 325 20" fill="none" stroke="#24243b" stroke-width="3"/>
  <g class="ft-bulbs"/>
  <g transform="matrix(1 -.5 0 1 126 164)"><rect width="116" height="100" fill="#382436" stroke="#bb8167" stroke-width="7"/><rect x="6" y="6" width="104" height="88" fill="var(--print)"/><circle cx="76" cy="35" r="17" fill="#ffdc92"/><path d="M6 81L44 39L73 68L90 49L110 75V94H6Z" fill="#7d4556"/><path d="M6 64L43 86L69 65L110 88V94H6Z" fill="#573750"/></g>
  <path d="M65 397L336 264L754 470L482 611Z" fill="var(--rug)" stroke="#35243b" stroke-width="4"/>
  <path d="M85 398L336 276L732 470L482 599Z" fill="none" stroke="#cf8671" stroke-width="3"/>
  <path d="M103 398L336 284L712 470L482 589Z" fill="none" stroke="#d38e72" stroke-width="1.5"/>
 </g>
 <use href="#ft-home-plant" transform="translate(100 377) scale(1.6)"/>
 <path d="M0 0H322V204L800 443V640H0Z" fill="#091333" opacity=".13"/>
 <path d="M107 375L363 247L679 413L422 542Z" fill="#0c0e27" opacity=".29"/>
 <g stroke="#17182a" stroke-width="4" stroke-linejoin="round">
  <path d="M239 313V439L342 388V264Z" fill="#191e31"/>
  <path d="M239 313V439L249 444V318Z" fill="#3d3e51"/>
  <path d="M508 446V568L612 516V394Z" fill="#191f31"/>
  <path d="M500 441V564L508 568V445Z" fill="#414156"/>
  <path d="M210 304L333 243L635 394V404L511 466L210 315Z" fill="#6c504b"/>
  <path d="M210 304L333 243L635 394L511 456Z" fill="url(#ft-home-board)" stroke="#44333c"/>
  <path d="M211 305L511 455L634 394" fill="none" stroke="#ddb68c" opacity=".48" stroke-width="2"/>
 </g>
 <ellipse class="awake" cx="413" cy="341" rx="175" ry="85" fill="url(#ft-home-cyan)" transform="rotate(25 413 341)"/>
 <g>
  <ellipse cx="289" cy="282" rx="174" ry="155" fill="url(#ft-home-gold)" opacity=".46"/>
  <ellipse cx="302" cy="309" rx="25" ry="10" fill="#3e2a37"/><path d="M302 308V252L272 230L298 188L332 199" stroke="#493341" stroke-width="9" stroke-linejoin="round" fill="none"/>
  <path d="M315 211Q322 172 349 196L363 222Z" fill="#e79244" stroke="#5c3b3b" stroke-width="3"/>
  <ellipse cx="339" cy="217" rx="24" ry="6" fill="#fff2c5" transform="rotate(12 339 217)"/>
  <path d="M317 211L245 311Q320 368 414 325L361 220Z" fill="url(#ft-home-gold)" opacity=".78"/>
 </g>
 <path d="M369 322L401 306L443 327L410 343Z" fill="#111a32" stroke="#53566b" stroke-width="3"/>
 <path d="M397 280V325L410 331V288" fill="#252e41" stroke="#10162b" stroke-width="3"/>
 <g transform="matrix(1 .5 0 1 331 181)">
  <path d="M0 0L8 -8H163V98L155 106H0Z" fill="#35455b" stroke="#11182c" stroke-width="3"/>
  <rect width="155" height="106" rx="4" fill="#121d32" stroke="#1b263d" stroke-width="4"/>
  <rect x="5" y="5" width="145" height="94" fill="#0c1427"/>
  <g class="awake">
   <rect x="5" y="5" width="145" height="94" fill="#122944"/>
   <path d="M5 16H150M29 16V99" stroke="#315273" stroke-width="2"/>
   <circle cx="12" cy="10" r="2" fill="#f5787a"/><circle cx="19" cy="10" r="2" fill="#ffcf76"/><circle cx="26" cy="10" r="2" fill="#7befc6"/>
   <g class="ft-code" stroke-width="4">
    <path d="M10 25H24M10 35H17M10 45H22M10 55H24M10 65H18" stroke="#477497"/>
    <path d="M38 26H73M50 46H80M50 66H74M37 86H61" stroke="#61edcd"/>
    <path d="M79 26H120M44 36H78M86 46H136M58 56H116M82 66H113M44 76H81" stroke="#92bcf6"/>
    <path d="M83 36H99M88 76H104" stroke="#d5a2ed"/>
    <path class="caret" d="M66 86H73" stroke="#fff0bb"/>
   </g>
   <g class="caution"><path d="M79 26L108 77H50Z" stroke="#ffcc61" fill="#554330" stroke-width="3" stroke-linejoin="round"/><path d="M79 44V58M79 65V66" stroke="#ffcc61" stroke-width="5" stroke-linecap="round"/></g>
   <circle cx="144" cy="103" r="2" fill="var(--ft-signal)"/>
  </g>
  <g class="asleep"><path d="M5 5H80L28 99H5Z" fill="#222e44" opacity=".5"/><circle cx="145" cy="103" r="1.6" fill="#74829a"/></g>
 </g>
 <g transform="matrix(1 .5 -1 .5 349 333)">
  <rect width="114" height="32" y="3" rx="4" fill="#101326"/><rect width="114" height="31" rx="4" fill="#30354c" stroke="#596375" stroke-width="2"/>
  <path d="M4 6H110M4 13H110M4 20H110M4 26H110" stroke="#768198" stroke-dasharray="6 3" stroke-width="3"/>
  <rect x="130" width="23" height="30" rx="11" fill="#20253e"/><path d="M140 4V14" stroke="#9a9cb4" stroke-width="2"/>
 </g>
 <g transform="translate(534 395)"><ellipse cy="2" rx="25" ry="10" fill="#44323c" opacity=".65"/><path d="M14 -24C37 -28 32 -3 14 -8" fill="none" stroke="#c67374" stroke-width="6"/><path d="M-17 -33V-4Q0 10 17 -4V-33" fill="#a45b63" stroke="#5b3c50" stroke-width="3"/><ellipse cy="-33" rx="17" ry="7" stroke="#d9958a" fill="#4e3340" stroke-width="4"/><path d="M-11 -24V-8" stroke="#cd7779" stroke-width="4"/></g>
 <g><use href="#ft-home-plant" transform="translate(587 391) scale(.58)"/></g>
 <g><path d="M0 0H322V204L800 443V640H0Z" fill="#091737" opacity=".17"/><ellipse class="awake" opacity=".46" cx="404" cy="290" rx="182" ry="164" fill="url(#ft-home-cyan)" style="mix-blend-mode:screen"/><ellipse cx="280" cy="290" rx="230" ry="210" fill="url(#ft-home-gold)" opacity=".35"/></g>
 <g transform="translate(321 482)">
  <ellipse cy="50" rx="86" ry="30" fill="#0a0e26" opacity=".39"/>
  <path d="M-48 58L0 39L48 58M0 39V-20M-30 26L0 39L30 26M0 39V70" fill="none" stroke="#131729" stroke-width="10" stroke-linecap="round"/>
  <path d="M0 36V-5" stroke="#697085" stroke-width="5"/>
  <path d="M-65 -35L-4 -67L69 -31V-19L7 13L-65 -23Z" stroke="#16182e" stroke-width="4" fill="url(#ft-home-seat)"/>
  <path d="M-65 -35L-4 -67L69 -31L7 1Z" fill="#3a4057"/>
  <path d="M-33 -54V-85L-6 -99" stroke="#151629" stroke-width="10" fill="none"/>
 </g>
 <foreignObject class="worker" x="164" y="100" width="320" height="420">
  <canvas xmlns="http://www.w3.org/1999/xhtml" width="640" height="840"></canvas>
 </foreignObject>
 <path d="M254 369L267 363L338 399V487L326 493L254 457Z" fill="url(#ft-home-seat)" stroke="#11162c" stroke-width="5" stroke-linejoin="round"/>
 <path d="M256 370L326 405V490M326 405L336 399" fill="none" stroke="#51536a" stroke-width="3"/>
 <path d="M264 388L315 414V471L264 445Z" fill="#292c46"/>
 <path d="M368 460V429L347 440L391 418" fill="none" stroke="#17182c" stroke-width="11" stroke-linejoin="round" stroke-linecap="round"/>
 <path d="M345 437L390 415" stroke="#535267" stroke-width="3"/>
 <g transform="translate(633 513)">
  <ellipse cy="19" rx="81" ry="37" fill="#241932" opacity=".56"/><ellipse rx="76" ry="39" fill="#713b54"/><ellipse cy="-13" rx="76" ry="34" fill="var(--pillow)" stroke="#e38a75" stroke-width="3"/>
  <ellipse cy="-28" rx="57" ry="26" fill="#d4804e"/>
  <path d="M-3 -46L0 -27M12 -46L17 -31M29 -43L33 -32" stroke="#a74f35" stroke-width="7" stroke-linecap="round"/>
  <path d="M-51 -33L-51 -57L-34 -47L-17 -57L-10 -35Q-5 -5 -33 -10Q-58 -9 -51 -33Z" fill="#ffb679"/>
  <path d="M-45 -28Q-41 -24 -37 -28M-29 -28Q-25 -24 -21 -28" stroke="#502e39" stroke-width="2.5" fill="none"/>
  <path d="M49 -28Q51 -2 -13 -5" fill="none" stroke="#f4a665" stroke-width="13" stroke-linecap="round"/>
 </g>
 <rect width="800" height="640" fill="url(#ft-home-dim)" pointer-events="none"/>
</svg>
`;
    room = host.querySelector('.ft-room');
    canvas = room.querySelector('canvas');
    // The bulbs follow the curve of the string. Buildings and stars stay put between visits.
    const stars = room.querySelector('.ft-stars'), city = room.querySelector('.ft-buildings'), bulbs = room.querySelector('.ft-bulbs');
    let seed = 63;
    const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    function add(parent, tag, attrs) {
      const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
      parent.append(node);
    }
    for (let j = 0; j < 74; j++) {
      add(stars, 'circle', { cx: 320 + random() * 480, cy: random() * 218, r: .5 + random() * .9, opacity: .3 + random() * .7 });
    }
    for (let i = 0; i < 2; i++) {
      for (let x = 311; x < 800;) {
        const width = 28 + Math.floor(47 * random()), y = 114 + (x - 310) * .16 + Math.floor(79 * random()) + i * 74;
        add(city, 'rect', { x, y, width, height: 330, fill: i ? '#1c2747' : '#303966' });
        add(city, 'rect', { x, y, width: 9, height: 325, fill: '#151f3f', opacity: .45 });
        if (random() > .6) add(city, 'rect', { x: x + 11, y: y - 13, width: 3, height: 14, fill: '#2e3964' });
        for (let u = x + 13; u < x + width - 4; u += 9) {
          for (let v = y + 8; v < x * .5 + 23; v += 12) {
            if (random() > .53) add(city, 'rect', { x: u, y: v, width: 4, height: 5, fill: random() > .55 ? '#ffd593' : '#92bcfa', opacity: .18 + .67 * random() });
          }
        }
        x += width + 2;
      }
    }
    for (let j = 0; j < 9; j++) {
      const t = (j + .5) / 9, cx = 4 + 294*t + 27*t*t, cy = 50 + 228*t - 258*t*t;
      add(bulbs, 'circle', { cx, cy, r: 28, fill: 'url(#ft-home-gold)', opacity: .65 });
      add(bulbs, 'circle', { cx, cy, r: 4, fill: '#ffe2a2' });
    }
  }

  function paint() {
    const typing = previousState === 'working' && agent.activity === 'type';
    const now = performance.now();
    if (!lastPaint || now - lastPaint >= (typing ? 64 : 200)) {
      Office.drawHomeWorker(canvas, agent, typing);
      lastPaint = now;
    }
    if (!reduced.matches) frame = requestAnimationFrame(paint);
  }
  function hide() {
    if (!agent) return;
    cancelAnimationFrame(frame);
    host.hidden = true;
    previousState = agent = null;
  }
  function show(person, mode) {
    if (!room) build();
    const move = agent?.id !== person.id;
    agent = person;
    if (!move && previousState === mode) return;
    host.hidden = false;
    previousState = mode;
    host.dataset.mode = mode;
    if (move) {
      let seed = 0;
      for (const c of agent.id) seed = (31 * seed + c.charCodeAt(0)) >>> 0;
      const palette = palettes[seed % palettes.length];
      ['--print', '--rug', '--pillow'].forEach((name, i) => room.style.setProperty(name, palette[i]));
      if (!reduced.matches) room.animate([
        { opacity: .15, transform: 'scale(.76)' },
        { opacity: 1, transform: 'scale(1.025)', offset: .76 },
        { opacity: 1, transform: 'scale(1)' },
      ], { duration: 1050, easing: 'cubic-bezier(.22,.62,.24,1)' });
    }
    cancelAnimationFrame(frame);
    lastPaint = 0;
    if (mode === 'working' || mode === 'permission') paint();
  }
  return { show, hide };
};
