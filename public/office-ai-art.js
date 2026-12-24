/* Original Office AI models. The same drawing is used on the floor, in the
   assistant close-up, and in display preferences. Each instance has local paint IDs. */
'use strict';
window.officeAIModel = (() => {
  const template = document.createElement('template');
  template.innerHTML = `<svg viewBox="0 0 360 360" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
<defs>
 <linearGradient id="brass" x2=".9" y2=".5"><stop stop-color="#9e5415"/><stop offset=".18" stop-color="#f9b64d"/><stop offset=".33" stop-color="#fff2b3"/><stop offset=".56" stop-color="#d48625"/><stop offset=".8" stop-color="#ffe09a"/><stop offset=".95" stop-color="#a86512"/><stop offset="1" stop-color="#ffd34c"/></linearGradient>
 <linearGradient id="rim"><stop stop-color="#101931"/><stop offset=".25" stop-color="#34455d"/><stop offset=".38" stop-color="#475c76"/><stop offset=".58" stop-color="#25344d"/><stop offset=".86" stop-color="#0b1629"/><stop offset="1" stop-color="#3b4b65"/></linearGradient>
 <linearGradient id="plate" x2=".2" y2="1"><stop stop-color="#536b89"/><stop offset=".35" stop-color="#1a293e"/><stop offset="1" stop-color="#162138"/></linearGradient>
 <radialGradient id="aura"><stop stop-color="var(--fx)" stop-opacity=".76"/><stop offset=".6" stop-color="var(--fx)" stop-opacity=".24"/><stop offset="1" stop-color="var(--fx)" stop-opacity="0"/></radialGradient>
 <radialGradient id="shade"><stop stop-color="#09122c" stop-opacity=".85"/><stop offset=".72" stop-color="#09122c" stop-opacity=".32"/><stop offset="1" stop-color="#09122c" stop-opacity="0"/></radialGradient>
 <radialGradient id="pearl" cx=".32" cy=".18" r=".82"><stop stop-color="#fff"/><stop offset=".41" stop-color="#fffdf7"/><stop offset=".72" stop-color="#e0e6f2"/><stop offset=".9" stop-color="#a0b4ce"/><stop offset=".97" stop-color="#718aa7"/><stop offset="1" stop-color="#def6ff"/></radialGradient>
 <radialGradient id="glass" cx=".3" cy=".02" r="1.1"><stop stop-color="#354f6c"/><stop offset=".44" stop-color="#14273e"/><stop offset=".85" stop-color="#040e24"/><stop offset="1" stop-color="#2b4f67"/></radialGradient>
 <linearGradient id="shine" x2=".18" y2="1"><stop stop-color="white" stop-opacity=".85"/><stop offset="1" stop-color="white" stop-opacity="0"/></linearGradient>
 <radialGradient id="bubble" cx=".41" cy=".33" r=".68"><stop stop-color="#3d538d"/><stop offset=".32" stop-color="#182948"/><stop offset=".58" stop-color="#113757"/><stop offset=".75" stop-color="#176b86"/><stop offset=".84" stop-color="var(--fx)"/><stop offset=".9" stop-color="#8b79f5"/><stop offset=".96" stop-color="#b1faff"/><stop offset="1" stop-color="#fff"/></radialGradient>
 <linearGradient id="halo" x2=".5" y2="1"><stop stop-color="#fff"/><stop offset=".3" stop-color="var(--fx)"/><stop offset=".55" stop-color="#7290ff" stop-opacity=".55"/><stop offset=".8" stop-color="#dbb3ff"/><stop offset="1" stop-color="#fff9bc"/></linearGradient>
 <linearGradient id="beam" x2="0" y2="1"><stop stop-color="var(--fx)" stop-opacity="0"/><stop offset=".55" stop-color="var(--fx)" stop-opacity=".07"/><stop offset="1" stop-color="var(--fx)" stop-opacity=".73"/></linearGradient>
 <linearGradient id="hair" x2=".25" y2="1"><stop stop-color="#634236"/><stop offset=".38" stop-color="#412634"/><stop offset="1" stop-color="#24192b"/></linearGradient>
 <linearGradient id="silk" x2=".5" y2="1"><stop stop-color="#50a795"/><stop offset=".6" stop-color="#247976"/><stop offset="1" stop-color="#104251"/></linearGradient>
 <linearGradient id="ice" x2=".3" y2="1"><stop stop-color="#e2ffff"/><stop offset=".36" stop-color="var(--fx)"/><stop offset=".65" stop-color="#5b9cee"/><stop offset="1" stop-color="#225399" stop-opacity=".85"/></linearGradient>
 <linearGradient id="mist" x2="0" y2="1"><stop stop-color="#175380"/><stop offset=".62" stop-color="#2577a6"/><stop offset="1" stop-color="var(--fx)" stop-opacity="0"/></linearGradient>
 <radialGradient id="skin" cx=".36" cy=".32" r=".75"><stop stop-color="#ffe2bf"/><stop offset=".72" stop-color="#ffc899"/><stop offset="1" stop-color="#e89776"/></radialGradient>
 <linearGradient id="wood" x2=".15" y2="1"><stop stop-color="#e4b786"/><stop offset="1" stop-color="#bc8857"/></linearGradient>
 <pattern id="scan" width="8" height="4" patternUnits="userSpaceOnUse"><path d="M0 1H8" stroke="#c9ffff" stroke-width=".8" opacity=".44"/></pattern>
 <path id="star" d="M0-12Q1-1 10 0Q1 1 0 12Q-1 1-10 0Q-1-1 0-12"/>
 <g id="floatpanel"><rect width="54" height="42" rx="8" fill="#163254" fill-opacity=".89" stroke="var(--fx)"/><path d="M9 11h20M9 21h34M9 30h17" stroke="var(--fx)" stroke-width="3" stroke-linecap="round"/></g>
</defs>
<g class="oa-base">
 <ellipse cx="180" cy="315" rx="136" ry="39" fill="url(#shade)"/>
 <path d="M75 294v14a105 27 0 0 0 210 0v-14" fill="url(#rim)" stroke="#26304d"/>
 <path d="M76 304a104 27 0 0 0 208 0" fill="none" stroke="url(#brass)" stroke-width="3"/>
 <ellipse cx="180" cy="294" rx="105" ry="28" fill="url(#plate)" stroke="url(#brass)" stroke-width="2"/>
 <ellipse cx="180" cy="293" rx="89" ry="23" fill="#0c1a32" stroke="#516787"/>
 <ellipse class="oa-light" cx="180" cy="293" rx="77" ry="20" fill="none" stroke="var(--fx)" stroke-width="2"/>
 <ellipse cx="180" cy="292" rx="63" ry="16" fill="url(#aura)"/>
 <path d="M165 328h30" stroke="#081329" stroke-width="6" stroke-linecap="round"/>
 <path d="M168 328h24" stroke="var(--fx)" stroke-width="2.8" stroke-linecap="round" class="oa-light"/>
 <ellipse cx="180" cy="277" rx="116" ry="49" fill="url(#aura)" opacity=".58"/>
</g>
<g class="oa-haloBack"><ellipse cx="180" cy="168" rx="180" ry="166" fill="url(#aura)" opacity=".38"/></g>
<g class="oa-spec" data-id="0">
 <g class="oa-float">
  <g class="oa-exhaust"><path d="M159 248L145 300Q180 310 215 300L201 248" fill="url(#beam)" opacity=".45"/><ellipse cx="180" cy="252" rx="24" ry="7" fill="var(--fx)" class="oa-light"/></g>
  <g class="oa-armL"><path d="M131 179Q105 178 94 207C88 222 92 242 104 240Q119 236 132 198" fill="url(#pearl)" stroke="#98aeca"/><path d="M95 203l26 10" stroke="url(#brass)" stroke-width="5"/></g>
  <g class="oa-armR"><path d="M227 183Q252 176 265 209C272 229 263 247 249 238L226 197" fill="url(#pearl)" stroke="#98aeca"/><path d="M238 211l25-10" stroke="url(#brass)" stroke-width="5"/></g>
  <path d="M145 236q1 22 35 22t35-22" fill="url(#rim)" stroke="url(#brass)" stroke-width="3"/>
  <path d="M132 174C109 191 125 251 180 251S249 189 226 174Z" fill="url(#pearl)" stroke="#c3d9ff"/>
  <path d="M132 184q40 22 96 0" stroke="url(#brass)" stroke-width="7" fill="none"/>
  <circle cx="180" cy="219" r="15" fill="url(#brass)"/><circle cx="180" cy="219" r="12" fill="url(#glass)"/>
  <use href="#star" transform="translate(180 219) scale(.78)" fill="var(--fx)" class="oa-light"/>
  <g class="oa-head">
   <path d="M180 65V35" stroke="#564923" stroke-width="6"/><path d="M179 65V35" stroke="#ffe483" stroke-width="3"/>
   <circle cx="180" cy="31" r="12" fill="url(#brass)"/><circle cx="180" cy="31" r="8" fill="var(--fx)" class="oa-light"/><circle cx="177" cy="28" r="3" fill="#fff"/>
   <rect x="65" y="95" width="230" height="64" rx="23" fill="url(#brass)"/>
   <rect x="62" y="105" width="227" height="42" rx="17" fill="url(#rim)"/>
   <path d="M65 114v22m221-22v22" stroke="var(--fx)" stroke-width="4" stroke-linecap="round" class="oa-light"/>
   <path d="M80 122C80 67 126 49 180 49S280 67 280 122C280 176 252 196 179 196S80 176 80 122Z" fill="url(#pearl)" stroke="#d2eaff" stroke-width="1.5"/>
   <path d="M94 130C94 94 118 81 180 81S266 94 266 130C266 169 241 181 180 181S94 169 94 130Z" fill="url(#brass)" stroke="#a36f1e" stroke-width="1"/>
   <path d="M98 130C98 97 120 85 180 85S262 97 262 130C262 166 237 177 180 177S98 166 98 130Z" fill="url(#glass)" stroke="#091328" stroke-width="2"/>
   <path d="M109 128C103 95 147 85 216 95Q132 98 109 128" fill="url(#shine)" opacity=".45"/>
   <path d="M116 71Q146 49 213 58" stroke="#fff" fill="none" stroke-width="3.5" opacity=".82" stroke-linecap="round"/>
   <g class="oa-features" transform="translate(180 133)"></g>
  </g>
 </g>
</g>
<g class="oa-spec" data-id="3">
 <g class="oa-fxWelcome" fill="none" stroke="var(--fx)" stroke-width="2">
  <circle class="oa-waveform" cx="180" cy="162" r="131"/><circle class="oa-waveform" cx="180" cy="162" r="144" style="animation-delay:.2s"/>
 </g>
 <g class="oa-float">
  <g transform="rotate(-20 180 160)"><ellipse cx="180" cy="160" rx="154" ry="58" stroke="url(#halo)" stroke-width="2" fill="none"/><g class="oa-satellite"><circle cx="31" cy="143" r="8" fill="url(#pearl)"/></g></g>
  <g class="oa-core">
   <circle cx="180" cy="159" r="108" fill="url(#bubble)" stroke="#d4fcff" stroke-width="2.5"/>
   <circle cx="180" cy="159" r="98" fill="none" stroke="#fff" stroke-opacity=".49" stroke-width="1.5"/>
   <g class="oa-swirl" stroke="url(#halo)" fill="none">
    <path d="M88 163Q89 85 159 70Q234 54 269 131Q254 97 196 85T88 163" opacity=".75" fill="url(#halo)"/>
    <path d="M98 200Q190 266 260 192Q217 262 145 239" stroke-width="3"/>
    <path d="M87 142Q72 206 157 243Q252 258 273 163" opacity=".7" stroke-width="2"/>
   </g>
   <ellipse cx="146" cy="95" rx="48" ry="19" fill="url(#shine)" opacity=".64" transform="rotate(-21 146 95)"/>
   <path d="M95 130Q112 87 149 77" fill="none" stroke="#fff" stroke-width="5" opacity=".84" stroke-linecap="round"/>
   <circle cx="106" cy="145" r="4" fill="#fff" opacity=".63"/>
   <g class="oa-features" transform="translate(180 160) scale(.94)"></g>
   <use href="#star" transform="translate(234 99) scale(.73)" fill="#fff"/>
   <use href="#star" transform="translate(245 105) scale(.32)" fill="#fff"/>
  </g>
  <path d="M38 195C28 275 324 156 322 115" stroke="url(#halo)" stroke-width="3" fill="none"/>
  <g class="oa-satellite"><circle cx="89" cy="226" r="10" fill="url(#brass)"/><circle cx="293" cy="155" r="6" fill="#fff" class="oa-light"/></g>
 </g>
</g>
<g class="oa-spec" data-id="1">
 <path d="M68 58L125 295Q180 307 235 295L292 58" fill="url(#beam)" opacity=".63"/>
 <g fill="none" stroke="var(--fx)" stroke-width="1.5" opacity=".8">
  <ellipse cx="180" cy="270" rx="91" ry="23" class="oa-ring"/>
  <ellipse cx="180" cy="243" rx="116" ry="31" class="oa-ring" stroke-dasharray="40 22 13 4"/>
  <path d="M90 121V80h36m107 0h37v41M86 172v21h21m167-21v21h-21" opacity=".85"/>
 </g>
 <g class="oa-float">
  <path d="M95 247Q98 209 127 195L163 175H199L237 196Q267 211 265 247Q178 298 95 247" fill="url(#mist)" stroke="#90ffff" stroke-width="1.8"/>
  <path d="M161 155v30l19 32 20-32v-30Z" fill="url(#ice)"/>
  <path d="M158 179L134 192L169 225L180 217L192 225L226 192L201 179L180 211Z" fill="#2d4e91" stroke="var(--fx)" stroke-width="2"/>
  <path d="M110 224l26 7 10 21m106-28-26 7-10 21M180 220v40" fill="none" stroke="var(--fx)" stroke-width="2"/>
  <use href="#star" transform="translate(180 236)" fill="#fff" class="oa-light"/>
  <g class="oa-head">
   <circle cx="180" cy="112" r="90" stroke="var(--fx)" opacity=".6" stroke-width="1" fill="none"/>
   <path d="M109 163Q79 42 168 37Q264 25 251 165L224 183H139Z" fill="#20578a" stroke="#a3fff3" stroke-width="2"/>
   <path d="M121 104Q126 44 186 50Q239 53 239 109Q239 174 180 177Q121 172 121 104Z" fill="url(#ice)" stroke="#ebffff" stroke-width="2.5"/>
   <path d="M115 175Q90 88 125 54C159 19 213 35 227 54Q261 68 247 172L228 149L224 97Q198 85 192 67Q182 94 136 104L134 144Z" fill="url(#ice)" stroke="#d4ffff" stroke-width="2.4"/>
   <path d="M125 94Q174 77 181 48M135 79Q149 49 170 46M205 53Q211 69 232 81M118 119L118 156" fill="none" stroke="#eefcff" stroke-width="2.8" stroke-linecap="round"/>
   <path d="M128 73Q159 25 218 50Q200 33 180 34Q141 34 128 73" fill="#fff" opacity=".65"/>
   <path d="M113 94Q126 28 181 28Q239 27 248 96" stroke="#243f77" stroke-width="6" fill="none"/>
   <path d="M113 94Q126 28 181 28Q239 27 248 96" stroke="var(--fx)" stroke-width="2.5" fill="none"/>
   <path d="M111 105v29M249 105v29" stroke="#23447b" stroke-width="22" stroke-linecap="round"/>
   <path d="M110 104v30M250 104v30" stroke="var(--fx)" stroke-width="7" stroke-linecap="round" class="oa-light"/>
   <path d="M248 135Q241 159 207 155" fill="none" stroke="#122a55" stroke-width="3"/>
   <rect x="198" y="151" width="16" height="7" rx="3" fill="#e6ffff"/>
   <g class="oa-features" transform="translate(180 122) scale(.72)"></g>
  </g>
  <path d="M96 245Q99 206 126 198L145 181L115 158Q92 130 108 87Q115 33 177 32Q246 29 252 88Q270 130 240 161L218 184L238 199Q265 212 266 245Q184 298 96 245" fill="url(#scan)"/>
 </g>
 <g class="oa-fxWelcome">
  <g transform="translate(16 120) rotate(-8)"><g class="oa-graph oa-note" fill="var(--fx)">
   <rect width="84" height="85" rx="12" stroke="var(--fx)" fill="#0b2645" fill-opacity=".92" stroke-width="2"/>
   <path d="M12 19h46M12 26h23" stroke="#d1faff" stroke-width="3" stroke-linecap="round"/>
   <rect x="12" y="53" width="10" height="18" rx="3"/><rect x="29" y="41" width="10" height="30" rx="3" style="animation-delay:.14s"/><rect x="46" y="48" width="10" height="23" rx="3" style="animation-delay:.22s"/><rect x="63" y="32" width="10" height="39" rx="3" style="animation-delay:.3s"/>
  </g></g>
 </g>
 <g class="oa-scanline"><path d="M82 114H274" stroke="var(--fx)" stroke-width="1.6" class="oa-light"/><circle cx="82" cy="114" r="3" fill="white"/></g>
</g>
<g class="oa-spec" data-id="2">
 <ellipse cx="180" cy="315" rx="170" ry="43" fill="url(#shade)"/>
 <rect x="92" y="114" width="176" height="169" fill="url(#rim)" stroke="#435577" stroke-width="5" rx="37"/>
 <path d="M117 219Q100 87 180 100Q267 88 243 221Z" fill="url(#hair)"/>
 <g class="oa-officeworker">
  <path d="M91 241Q88 183 141 171L180 169L222 171Q276 183 270 241Z" fill="url(#silk)" stroke="#104951" stroke-width="2"/>
  <path d="M158 145v37l22 25 22-25v-37Z" fill="url(#skin)"/>
  <path d="M146 163L180 192L213 163L207 215H152Z" fill="#fffbec"/>
  <path d="M180 192l-30-19 4 19-7 9 28-4-5 33 11-11 12 9-9-31 27 5-5-14 5-14Z" fill="url(#brass)"/>
  <path d="M149 165L127 177L135 191L123 196L160 228L164 215ZM211 165L234 177L226 191L238 196L202 228L196 215Z" fill="#155555"/>
  <path d="M114 200Q104 214 111 246M246 200Q256 214 248 246" stroke="#153d50" fill="none" stroke-width="3"/>
  <g class="oa-head">
   <circle cx="209" cy="48" r="34" fill="url(#hair)"/>
   <path d="M181 39Q213 34 228 58" fill="none" stroke="#f3bf5d" stroke-width="7"/>
   <path d="M107 143Q81 108 106 61C126 19 229 22 250 61Q267 102 249 147L210 164H138Z" fill="url(#hair)"/>
   <circle cx="115" cy="118" r="15" fill="url(#skin)"/><circle cx="245" cy="118" r="15" fill="url(#skin)"/>
   <path d="M116 102C119 65 137 49 180 49Q240 48 244 102C249 146 221 174 180 174C139 174 112 147 116 102" fill="url(#skin)"/>
   <path d="M101 110Q91 36 167 33Q248 21 255 96L239 131L231 94Q206 85 193 63Q186 93 122 101L120 131Z" fill="url(#hair)"/>
   <path d="M116 79Q128 48 177 48M121 88Q152 85 166 68M206 51Q232 63 236 80" fill="none" stroke-linecap="round" stroke="#866052" stroke-width="5" opacity=".6"/>
   <path d="M135 103q8-6 19-3m52 0q11-3 19 3" stroke="#693f37" stroke-width="3.6" fill="none" stroke-linecap="round"/>
   <g class="oa-features" transform="translate(180 121) scale(.81)"></g>
   <g fill="#fffbf00d" stroke="#533737" stroke-width="3"><rect x="123" y="108" width="49" height="32" rx="13"/><rect x="188" y="108" width="49" height="32" rx="13"/><path d="M172 118Q180 114 188 118M116 111l8 5m113 0 8-5"/></g>
   <path d="M130 120l5-6m60 6 5-6" stroke="#fff" stroke-width="3" stroke-linecap="round"/>
   <circle cx="110" cy="134" r="6" fill="url(#brass)"/><circle cx="250" cy="134" r="6" fill="url(#brass)"/>
   <path d="M226 75l15-9m-10 18 14-9" stroke="#ffdf82" stroke-linecap="round" stroke-width="4"/>
  </g>
 </g>
 <path d="M50 270H310V309L180 341L50 309Z" fill="url(#rim)"/>
 <path d="M59 290L180 317L301 290V304L180 333L59 304Z" fill="#142c3e"/>
 <path d="M21 267v11l159 35 159-35v-11" fill="#79462e" stroke="#734125" stroke-linejoin="round" stroke-width="2"/>
 <path d="M20 267L64 221H296L340 267L180 302Z" fill="url(#wood)" stroke="#f3c187" stroke-width="2"/>
 <path d="M40 270L320 254M46 244l154-7m-92 46 49-3" stroke="#784524" stroke-width="1" opacity=".35"/>
 <ellipse cx="175" cy="258" rx="100" ry="20" fill="url(#shade)"/>
 <g class="oa-hands"><path d="M104 226l8 11m129-11-8 11" stroke="#fffdee" stroke-width="24" stroke-linecap="round"/><path d="M114 239l18 4m100-4-17 4" stroke="#ffcca5" stroke-width="21" stroke-linecap="round"/></g>
 <path d="M110 256l14-25h112l14 25-70 11Z" fill="#26374b"/>
 <path d="M108 258L99 198Q98 190 106 190H254Q262 190 261 198L252 258Z" fill="url(#plate)" stroke="#65778a" stroke-width="2"/>
 <path d="M108 259H252" stroke="url(#brass)" stroke-width="5"/>
 <use href="#star" transform="translate(180 223) scale(1.25)" fill="var(--fx)" class="oa-light"/>
 <ellipse cx="70" cy="253" rx="24" ry="7" fill="url(#shade)"/>
 <path d="M54 225l4 23Q70 258 82 248l4-23Z" fill="url(#pearl)"/>
 <path d="M70 229Q43 223 43 199Q70 199 70 229Q63 184 78 183Q95 197 70 229Q87 194 98 205Q100 226 70 229" fill="url(#silk)" stroke="#629f6a" stroke-width="2"/>
 <path d="M299 228Q322 225 313 240Q310 245 298 245" fill="none" stroke="#f6e5c8" stroke-width="6"/>
 <path d="M269 225l3 23Q285 257 298 248l4-23" fill="url(#pearl)"/>
 <ellipse cx="285.5" cy="225" rx="16" ry="5" fill="#68392a" stroke="#fff3db" stroke-width="3"/>
 <path class="oa-steam" d="M279 214q-4-7 1-12t-1-10m12 21q-5-5 0-12" stroke="#fff" fill="none" stroke-width="2.4" stroke-linecap="round"/>
 <path d="M254 270l44-6 11 8-45 9Z" fill="#fdf2df"/><path d="M267 263l32 10" stroke="#152944" stroke-width="3" stroke-linecap="round"/>
 <g class="oa-fxWelcome">
  <g transform="translate(44 133) rotate(-12)">
   <g class="oa-note">
    <rect width="73" height="94" rx="7" fill="#995725"/><rect width="73" height="88" rx="6" fill="#fffcf2"/>
    <rect x="20" y="-4" width="33" height="13" rx="4" fill="url(#brass)"/>
    <path d="M12 23h48m-48 9h28" stroke="#4e6177" stroke-width="4" stroke-linecap="round"/>
    <circle cx="37" cy="60" r="17" fill="#2b937a"/><path d="M29 60l5 5 11-12" stroke="white" fill="none" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
   </g>
  </g>
 </g>
 <rect x="154" y="292" width="52" height="19" rx="4" fill="url(#brass)"/><path d="M164 301h32" stroke="#67462e" stroke-width="3" stroke-dasharray="5 3"/>
</g>
<g class="oa-decor">
 <g class="oa-think oa-fx"><g transform="translate(235 56)"><rect width="75" height="42" y="-29" rx="20" fill="#172740" stroke="var(--fx)" stroke-width="2"/><circle class="oa-beat" cx="19" cy="-8" r="5" fill="var(--fx)"/><circle class="oa-beat" cx="37" cy="-8" r="5" fill="var(--fx)"/><circle class="oa-beat" cx="55" cy="-8" r="5" fill="var(--fx)"/></g></g>
 <g class="oa-work oa-fx"><use class="oa-docL" href="#floatpanel" transform="translate(12 128) rotate(-9)"/><use class="oa-docR" href="#floatpanel" transform="translate(292 79) rotate(9)"/></g>
 <g class="oa-done oa-fx"><g class="oa-seal"><circle cx="277" cy="68" r="27" fill="#137c69" stroke="#acffe5" stroke-width="3"/><path d="M265 68l8 8 16-18" stroke="#fff" stroke-width="6" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g></g>
 <g class="oa-ask oa-fx"><g class="oa-notice"><circle cx="277" cy="68" r="26" fill="#ffca4b" stroke="#fff1ae" stroke-width="3"/><path d="M277 54v15m0 11v.5" stroke="#623812" stroke-width="6" stroke-linecap="round"/></g></g>
 <g class="oa-zzz oa-fx" stroke="#e7e8ff" stroke-width="5.5" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M249 94h13l-13 15h13"/><path d="M272 66h17l-17 19h17"/><path d="M290 32h22l-22 23h22"/></g>
</g>
</svg>

<svg>
 <g class="oa-mask">
  <g class="oa-gaze">
   <g class="oa-blink">
    <g class="oa-both"><rect x="-45" y="-16" width="16" height="31" rx="8"/><rect x="29" y="-16" width="16" height="31" rx="8"/></g>
    <path class="oa-pupil" d="M-39-9v2m74-2v2" fill="none" stroke="#fff" stroke-linecap="round" stroke-width="5"/>
   </g>
   <path class="oa-happy" d="M-51 2q14-26 28 0M23 2q14-26 28 0"/>
   <path class="oa-sleepy" d="M-51 3q14 10 28 0M23 3q14 10 28 0"/>
   <path class="oa-smile" d="M-11 22q11 12 22 0"/>
   <ellipse class="oa-oh" cy="24" rx="6" ry="7"/>
   <path class="oa-cheeks" d="M-64 15h10m108 0h10" stroke="#ff959a" stroke-width="6" opacity=".87"/>
  </g>
 </g>
</svg>`;
  let serial = 0;
  // characters after the first four are drawn whole in office-ai-folk.js
  const crops = ['66 44 228 208', '77 22 206 197', '80 17 200 196', '53 36 254 240',
    '70 32 220 220', '104 27 152 152', '130 19 104 104', '108 36 144 144', '104 43 152 152', '126 8 108 108'];
  const make = (tag, attrs) => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, val] of Object.entries(attrs)) el.setAttribute(key, val);
    return el;
  };
  return function drawModel(idx, thumb = false, particles = false, folk = '') {
    const svg = template.content.firstElementChild.cloneNode(true);
    svg.querySelectorAll('.oa-spec').forEach(g => { if (+g.dataset.id !== idx) g.remove(); });
    if (folk) {
      svg.querySelectorAll('.oa-base, .oa-haloBack').forEach(g => g.remove());
      svg.querySelector('.oa-decor').before(window.officeAIFolk(folk));
    } else svg.querySelector('.oa-features').append(template.content.querySelector('.oa-mask').cloneNode(true));
    if (thumb) {
      svg.setAttribute('viewBox', crops[idx]);
      svg.querySelector('.oa-fxWelcome')?.remove();
    } else if (particles) {
      for (let n = 0; n < 16; n++) {
        const angle = n * 2.39996;
        const x = 180 + Math.cos(angle) * (idx === 2 ? 147 : 134), y = 165 + Math.sin(angle) * 120;
        const wrapper = make('g', { transform: 'translate(' + x + ' ' + y + ') scale(' + (n % 4 === 0 ? .75 : .23 + n % 3 * .09) + ')' });
        const star = make('use', { href: '#star', class: 'oa-particle', fill: ['#fff2af', 'var(--fx)', '#fff'][n % 3] });
        star.style.setProperty('--speed', 3 + n % 4 * .68 + 's');
        star.style.setProperty('--lag', -n * .61 + 's');
        wrapper.append(star);
        svg.append(wrapper);
      }
    }
    const prefix = 'officeAI' + (++serial) + '-';
    for (const el of svg.querySelectorAll('*')) {
      for (const { name, value } of Array.from(el.attributes)) {
        if (name === 'id') el.id = prefix + value;
        if (name === 'href' && value.startsWith('#')) el.setAttribute(name, '#' + prefix + value.slice(1));
        if (value.startsWith('url(#')) el.setAttribute(name, value.replace('url(#', 'url(#' + prefix));
      }
    }
    return svg;
  };
})();
