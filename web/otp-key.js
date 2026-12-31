// Native ES-module port of https://github.com/iayushch/otp-key
// Zero external dependencies; SVG geometry + choreography synced for Atelier auth.

const MECH_W = 340;
const MECH_H = 268;
const SLOT_COUNT = 6;
const PITCH = 48;
const SLOT_W = 40;
const SLOT_H = 54;
const SLOT_TOP = 8;
const slotX = i => i * PITCH;
const cx = i => i * PITCH + SLOT_W / 2;

const BODY_TOP = 84;
const BODY_H = 142;
const bodyX = i => i * PITCH - 4;
const WINDOW = { x: -4, y: BODY_TOP, w: 288, h: BODY_H, r: 18 };
const LOCK = { x: -18, y: 68, w: 316, h: 190, r: 32 };
const LOCK_CX = LOCK.x + LOCK.w / 2;
const LOCK_CY = LOCK.y + LOCK.h / 2;
const FIT = { x: MECH_W / 2 - LOCK_CX, y: -12, scale: 0.82 };

const BLADE_TOP = 168;
const BLADE_BOTTOM = 202;
const TIP_X = -6;
const SHOULDER_X = 306;
const HEAD = { cx: 334, cy: 185, r: 14, lobe: 11, off: 14 };
const PLUG_CY = (BLADE_TOP + BLADE_BOTTOM) / 2;
const PLUG = { top: 158, bottom: 212 };

const PIN_W = 11;
const DRIVER_LEN = 20;
const SPRING_TOP = 112;
const SHEAR_Y = PLUG.top;
const LOCKED_OFFSET = [-7, 6, -4, 8, -6, 5];
const PIN_PARK = BLADE_TOP - 10;

const SHACKLE_D = 'M42 140 V60 A98 62 0 0 1 238 60 V84';
const SHACKLE_CLIP_Y = 78;
const SHACKLE_W = 22;
const SHACKLE_LIFT = 32;
const BREAK = { x: LOCK_CX, y: 150 };

const depthFor = digit => 5 + digit * 1.8;
const NOTCH_HALF_TOP = 13;
const NOTCH_HALF_FLOOR = 4;

const HOT = ['#FFFFFF', '#FFE7A3', '#FFB547', '#FF8A3D'];
const OK_SPARKS = ['#FFFFFF', '#F0FDF4', '#BBF7D0', '#4ADE80', '#22C55E'];
const SEAL_DOTS = 12;
const SEAL_PX = 164;
const SEAL_RISE = LOCK_CY + (BREAK.y - LOCK_CY) * FIT.scale + FIT.y - 90;

const T = BLADE_TOP - 12;
const B = BLADE_BOTTOM + 12;
const CRACK_A = [[92, T], [88, 176], [96, 188], [90, B]];
const CRACK_B = [[188, T], [184, 175], [193, 187], [186, B]];
const CRACK_C = [[303, T], [299, 176], [304, 186], [300, B]];
const ptsStr = list => list.map(p => p.join(',')).join(' ');
const rev = list => [...list].reverse();

const SHARDS = [
  { id: 'a', clip: ptsStr([[-30, T], ...CRACK_A, [-30, B]]) },
  { id: 'b', clip: ptsStr([...CRACK_A, ...rev(CRACK_B)]) },
  { id: 'c', clip: ptsStr([...CRACK_B, ...rev(CRACK_C)]) },
  { id: 'bow', clip: ptsStr([...CRACK_C, [372, B + 14], [372, T - 14]]) }
];
const KEY_CRACKS = [CRACK_A, CRACK_B, CRACK_C].map(c => `M${c.map(p => p.join(' ')).join(' L')}`);

const LOCK_CRACKS = [
  'M140 150 L118 132 L96 126 L70 104 L40 92 L8 78',
  'M140 150 L164 128 L190 120 L214 96 L246 86 L282 74',
  'M140 150 L112 166 L84 172 L52 196 L18 214 L-10 230',
  'M140 150 L170 170 L200 178 L232 204 L262 222 L290 242',
  'M140 150 L136 178 L142 204 L132 232 L138 256',
  'M140 150 L146 120 L138 96 L146 70',
  'M96 126 L92 100 L100 74',
  'M214 96 L222 72',
  'M84 172 L80 204 L92 238',
  'M200 178 L206 210 L196 248',
  'M52 196 L28 184 L-14 176',
  'M246 86 L262 106 L294 116'
];

const SHACKLE_PIECES = [
  { points: '-20,-80 92,-80 86,20 40,40 -20,40', cx: 46, cy: 10 },
  { points: '92,-80 192,-80 186,30 86,20', cx: 140, cy: -16 },
  { points: '192,-80 300,-80 300,40 186,30', cx: 236, cy: 10 }
];

function createRandom(seed) {
  let s = seed >>> 0;
  const next = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  return {
    range: (a, b) => a + (b - a) * next(),
    pick: arr => arr[Math.floor(next() * arr.length)]
  };
}

function makeLockShards() {
  const cols = 5, rows = 4, r = createRandom(21);
  const pts = [];
  for (let j = 0; j <= rows; j++) {
    pts[j] = [];
    for (let i = 0; i <= cols; i++) {
      const edgeX = i === 0 || i === cols;
      const edgeY = j === 0 || j === rows;
      pts[j][i] = [
        LOCK.x + (LOCK.w * i) / cols + (edgeX ? 0 : r.range(-11, 11)),
        LOCK.y + (LOCK.h * j) / rows + (edgeY ? 0 : r.range(-9, 9))
      ];
    }
  }
  const tris = [];
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const a = pts[j][i], b = pts[j][i + 1], c = pts[j + 1][i + 1], d = pts[j + 1][i];
      if ((i + j) % 2) tris.push([a, b, c], [a, c, d]);
      else tris.push([a, b, d], [b, c, d]);
    }
  }
  return tris.map(t => ({
    points: t.map(p => p.map(v => v.toFixed(1)).join(',')).join(' '),
    cx: (t[0][0] + t[1][0] + t[2][0]) / 3,
    cy: (t[0][1] + t[1][1] + t[2][1]) / 3
  }));
}
const LOCK_SHARDS = makeLockShards();

function rrect(x, y, w, h, r) {
  return `M${x + r} ${y} H${x + w - r} A${r} ${r} 0 0 1 ${x + w} ${y + r} V${y + h - r} A${r} ${r} 0 0 1 ${x + w - r} ${y + h} H${x + r} A${r} ${r} 0 0 1 ${x} ${y + h - r} V${y + r} A${r} ${r} 0 0 1 ${x + r} ${y} Z`;
}
const inset = (b, d) => rrect(b.x + d, b.y + d, b.w - 2 * d, b.h - 2 * d, Math.max(1, b.r - d));
const BODY_D = inset(LOCK, 0);
const WINDOW_D = inset(WINDOW, 0);
const FRAME_D = `${BODY_D} ${WINDOW_D}`;

function sparkle(x, y, r) {
  const k = r * 0.16;
  return `M${x} ${y - r} C${x + k} ${y - k} ${x + k} ${y - k} ${x + r} ${y} C${x + k} ${y + k} ${x + k} ${y + k} ${x} ${y + r} C${x - k} ${y + k} ${x - k} ${y + k} ${x - r} ${y} C${x - k} ${y - k} ${x - k} ${y - k} ${x} ${y - r}Z`;
}

function rosette(r, n) {
  const pt = k => {
    const a = (k / n) * Math.PI * 2 - Math.PI / 2;
    return [Math.cos(a) * r, Math.sin(a) * r].map(v => v.toFixed(2)).join(' ');
  };
  const bump = r * Math.sin(Math.PI / n) * 1.12;
  let d = `M${pt(0)}`;
  for (let k = 1; k <= n; k++) d += ` A${bump.toFixed(2)} ${bump.toFixed(2)} 0 0 1 ${pt(k)}`;
  return d + 'Z';
}

function bladePath(depths) {
  const t = BLADE_TOP, b = BLADE_BOTTOM;
  let d = `M${TIP_X} ${t + 15} Q${TIP_X + 1} ${t + 3} ${TIP_X + 11} ${t}`;
  for (let i = 0; i < SLOT_COUNT; i++) {
    const c = cx(i);
    const dep = Math.max(0, depths[i] ?? 0);
    d += ` L${c - NOTCH_HALF_TOP} ${t} L${c - NOTCH_HALF_FLOOR} ${(t + dep).toFixed(2)} L${c + NOTCH_HALF_FLOOR} ${(t + dep).toFixed(2)} L${c + NOTCH_HALF_TOP} ${t}`;
  }
  return d + ` L${SHOULDER_X} ${t} L${SHOULDER_X} ${b} L${TIP_X + 12} ${b} Q${TIP_X + 1} ${b} ${TIP_X} ${b - 9} Z`;
}

function springPath(c, y0, y1) {
  const coils = 6, h = (y1 - y0) / (coils * 2);
  let d = `M${c} ${y0}`;
  for (let k = 0; k < coils * 2; k++) {
    d += ` L${(c + (k % 2 ? 4.6 : -4.6)).toFixed(2)} ${(y0 + h * (k + 0.5)).toFixed(2)}`;
  }
  return d + ` L${c} ${y1}`;
}

const EASE = {
  linear: t => t,
  out2: t => 1 - (1 - t) * (1 - t),
  in2: t => t * t,
  inOut2: t => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
  inOut3: t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  expoOut: t => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t)),
  backOut: (s = 1.7) => t => 1 + (s + 1) * Math.pow(t - 1, 3) + s * Math.pow(t - 1, 2),
  backIn: (s = 1.4) => t => (s + 1) * t * t * t - s * t * t,
  bounceOut: t => {
    if (t < 1 / 2.75) return 7.5625 * t * t;
    if (t < 2 / 2.75) return 7.5625 * (t -= 1.5 / 2.75) * t + 0.75;
    if (t < 2.5 / 2.75) return 7.5625 * (t -= 2.25 / 2.75) * t + 0.9375;
    return 7.5625 * (t -= 2.625 / 2.75) * t + 0.984375;
  },
  elasticOut: t => (t <= 0 ? 0 : t >= 1 ? 1 : Math.pow(2, -9 * t) * Math.sin((t * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1)
};

// Lightweight transform state tracker so overlapping x/y/scale/rotation tweens compose cleanly
const tfState = new WeakMap();
function applyTransform(el, patch, origin) {
  if (!el) return;
  let s = tfState.get(el);
  if (!s) {
    s = { x: 0, y: 0, scale: 1, scaleX: 1, scaleY: 1, rot: 0 };
    tfState.set(el, s);
  }
  Object.assign(s, patch);
  const isSvg = el instanceof SVGElement;
  if (isSvg && origin) {
    const [ox, oy] = origin;
    el.setAttribute(
      'transform',
      `translate(${s.x.toFixed(2)} ${s.y.toFixed(2)}) translate(${ox} ${oy}) rotate(${s.rot.toFixed(1)}) scale(${(s.scale * s.scaleX).toFixed(3)} ${(s.scale * s.scaleY).toFixed(3)}) translate(${-ox} ${-oy})`
    );
  } else if (isSvg) {
    el.setAttribute('transform', `translate(${s.x.toFixed(2)} ${s.y.toFixed(2)}) rotate(${s.rot.toFixed(1)}) scale(${(s.scale * s.scaleX).toFixed(3)} ${(s.scale * s.scaleY).toFixed(3)})`);
  } else {
    el.style.transform = `translate3d(${s.x.toFixed(2)}px, ${s.y.toFixed(2)}px, 0) rotate(${s.rot.toFixed(1)}deg) scale(${(s.scale * s.scaleX).toFixed(3)}, ${(s.scale * s.scaleY).toFixed(3)})`;
  }
}

export function mountOtpKey(host, { maskedEmail = '', onVerifyCode, onResend, onSuccessDone, sfx = {} } = {}) {
  const uid = Math.random().toString(36).slice(2, 8);
  const id = n => `ok_${uid}_${n}`;
  const url = n => `url(#${id(n)})`;
  const range = Array.from({ length: SLOT_COUNT }, (_, i) => i);
  const BLANK = bladePath(Array(SLOT_COUNT).fill(0));
  const LOBES = [
    { x: HEAD.cx, y: HEAD.cy, r: HEAD.r },
    { x: HEAD.cx, y: HEAD.cy - HEAD.off, r: HEAD.lobe },
    { x: HEAD.cx + HEAD.off, y: HEAD.cy, r: HEAD.lobe },
    { x: HEAD.cx, y: HEAD.cy + HEAD.off, r: HEAD.lobe }
  ];

  host.innerHTML = `
    <div class="sl-okey" data-theme="dark" data-stage="entry">
      <div class="sl-okey__lane">
        <button type="button" data-part="banner" class="sl-okey__banner" hidden>
          <span class="sl-okey__avatar" aria-hidden="true">ES</span>
          <span class="sl-okey__banner-body">
            <span class="sl-okey__banner-top">
              <span class="sl-okey__banner-from">Studio Code</span>
              <span class="sl-okey__banner-time">now</span>
            </span>
            <span class="sl-okey__banner-text">
              <span class="sl-okey__banner-code" data-part="banner-digits"></span>
              <span> is your 6-digit code.</span>
            </span>
          </span>
          <span class="sl-okey__banner-fill">Fill</span>
        </button>
      </div>

      <div class="sl-okey__mech-stage">
        <div class="sl-okey__mech-box" data-part="mech-shake">
          <div class="sl-okey__abs" data-part="mech-bump">
            <div class="sl-okey__abs" data-part="mech-fit">
              <svg aria-hidden="true" class="sl-okey__svg" width="${MECH_W}" height="${MECH_H}" viewBox="0 0 ${MECH_W} ${MECH_H}">
                <defs>
                  <path id="${id('blade')}" data-part="blade" d="${BLANK}" />
                  <path id="${id('cut-faces')}" data-part="cut-faces" d="" />
                  <linearGradient id="${id('key-gold')}" x1="0" y1="${BLADE_TOP}" x2="0" y2="${BLADE_BOTTOM}" gradientUnits="userSpaceOnUse">
                    <stop offset="0" stop-color="#FFF6D8"/><stop offset="0.14" stop-color="#F9DB8A"/><stop offset="0.4" stop-color="#E2AE3E"/><stop offset="0.64" stop-color="#B9821F"/><stop offset="0.82" stop-color="#E8BF5E"/><stop offset="1" stop-color="#8E5F0C"/>
                  </linearGradient>
                  <linearGradient id="${id('bevel')}" x1="0" y1="${BLADE_TOP}" x2="0" y2="${BLADE_BOTTOM}" gradientUnits="userSpaceOnUse">
                    <stop offset="0" stop-color="#FFFDF2" stop-opacity="0.95"/><stop offset="0.45" stop-color="#FFF4D0" stop-opacity="0.25"/><stop offset="1" stop-color="#4A2D00" stop-opacity="0.75"/>
                  </linearGradient>
                  <linearGradient id="${id('polish')}" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stop-color="#FFF7DC"/><stop offset="0.3" stop-color="#F3C960"/><stop offset="0.55" stop-color="#B47A12"/><stop offset="0.82" stop-color="#F0C35A"/><stop offset="1" stop-color="#7C5208"/>
                  </linearGradient>
                  <linearGradient id="${id('polish-h')}" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0" stop-color="#8A5A0A"/><stop offset="0.3" stop-color="#FFEFC0"/><stop offset="0.55" stop-color="#E0AA3C"/><stop offset="1" stop-color="#7C5208"/>
                  </linearGradient>
                  <radialGradient id="${id('head')}" cx="${HEAD.cx - 9}" cy="${HEAD.cy - 12}" r="34" gradientUnits="userSpaceOnUse">
                    <stop offset="0" stop-color="#FFF8E0"/><stop offset="0.3" stop-color="#F6D27A"/><stop offset="0.65" stop-color="#C98F24"/><stop offset="1" stop-color="#8A5A0A"/>
                  </radialGradient>
                  <radialGradient id="${id('rivet')}" cx="0.35" cy="0.3" r="0.8">
                    <stop offset="0" stop-color="#FFF8E0"/><stop offset="0.4" stop-color="#F2C45C"/><stop offset="1" stop-color="#7C5208"/>
                  </radialGradient>
                  <radialGradient id="${id('gem')}" cx="0.36" cy="0.32" r="0.75">
                    <stop offset="0" stop-color="#FFF9E6"/><stop offset="0.28" stop-color="#FFD97A"/><stop offset="0.62" stop-color="#F29A1E"/><stop offset="1" stop-color="#9A4A00"/>
                  </radialGradient>
                  <linearGradient id="${id('body')}" x1="0" y1="${LOCK.y}" x2="0" y2="${LOCK.y + LOCK.h}" gradientUnits="userSpaceOnUse">
                    <stop offset="0" stop-color="#FFE9AC"/><stop offset="0.08" stop-color="#F4CC6C"/><stop offset="0.34" stop-color="#DDA53B"/><stop offset="0.6" stop-color="#B27B19"/><stop offset="0.82" stop-color="#D49E36"/><stop offset="1" stop-color="#6E4806"/>
                  </linearGradient>
                  <linearGradient id="${id('shackle')}" x1="40" y1="0" x2="240" y2="0" gradientUnits="userSpaceOnUse">
                    <stop offset="0" stop-color="#A06C16"/><stop offset="0.22" stop-color="#F7D88C"/><stop offset="0.5" stop-color="#C38B26"/><stop offset="0.76" stop-color="#FFE9AE"/><stop offset="1" stop-color="#8A5A0C"/>
                  </linearGradient>
                  <linearGradient id="${id('chrome')}" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0" stop-color="#5E6672"/><stop offset="0.32" stop-color="#F6F8FB"/><stop offset="0.58" stop-color="#B7BEC8"/><stop offset="1" stop-color="#4F5661"/>
                  </linearGradient>
                  <linearGradient id="${id('gunmetal')}" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0" stop-color="#2C3138"/><stop offset="0.34" stop-color="#A9B1BC"/><stop offset="0.6" stop-color="#636B76"/><stop offset="1" stop-color="#262A30"/>
                  </linearGradient>
                  <linearGradient id="${id('interior')}" x1="0" y1="${WINDOW.y}" x2="0" y2="${WINDOW.y + WINDOW.h}" gradientUnits="userSpaceOnUse">
                    <stop offset="0" stop-color="#1A150D"/><stop offset="0.5" stop-color="#0F0C08"/><stop offset="1" stop-color="#17120B"/>
                  </linearGradient>
                  <linearGradient id="${id('plug')}" x1="0" y1="${PLUG.top}" x2="0" y2="${PLUG.bottom}" gradientUnits="userSpaceOnUse">
                    <stop offset="0" stop-color="#3B3122"/><stop offset="0.22" stop-color="#6B5A3C"/><stop offset="0.5" stop-color="#3A3021"/><stop offset="1" stop-color="#1C1710"/>
                  </linearGradient>
                  <radialGradient id="${id('treasure')}" cx="${LOCK_CX}" cy="${PLUG.top - 6}" r="170" gradientUnits="userSpaceOnUse">
                    <stop offset="0" stop-color="#F0FDF4" stop-opacity="1"/><stop offset="0.25" stop-color="#86EFAC" stop-opacity="0.9"/><stop offset="0.6" stop-color="#22C55E" stop-opacity="0.4"/><stop offset="1" stop-color="#22C55E" stop-opacity="0"/>
                  </radialGradient>
                  <linearGradient id="${id('beam')}" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stop-color="#E5A94C" stop-opacity="0.2"/><stop offset="0.7" stop-color="#E5A94C"/><stop offset="1" stop-color="#FFFFFF"/>
                  </linearGradient>
                  <linearGradient id="${id('glint')}" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0" stop-color="#FFFFFF" stop-opacity="0"/><stop offset="0.5" stop-color="#FFFDF0" stop-opacity="0.95"/><stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/>
                  </linearGradient>
                  <filter id="${id('soft')}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="2.4"/></filter>
                  <filter id="${id('glow')}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="14"/></filter>
                  <clipPath id="${id('blade-clip')}"><use href="#${id('blade')}"/></clipPath>
                  <clipPath id="${id('body-clip')}"><path d="${FRAME_D}" fill-rule="evenodd" clip-rule="evenodd"/></clipPath>
                  <clipPath id="${id('window-clip')}"><path d="${WINDOW_D}"/></clipPath>
                  <clipPath id="${id('above-body')}"><rect x="-60" y="-120" width="460" height="${SHACKLE_CLIP_Y + 120}"/></clipPath>
                  ${SHARDS.map(s => `<clipPath id="${id('shard-' + s.id)}"><polygon points="${s.clip}"/></clipPath>`).join('')}
                </defs>

                <path data-part="body-glow" d="${BODY_D}" fill="#22C55E" filter="${url('glow')}" opacity="0"/>
                <path data-part="body-glow-err" d="${BODY_D}" fill="#EF4444" filter="${url('glow')}" opacity="0"/>

                ${range.map(i => `<line data-part="guide" class="sl-okey__guide" x1="${cx(i)}" x2="${cx(i)}" y1="${SLOT_TOP + SLOT_H + 6}" y2="${BLADE_TOP - 6}" stroke-dasharray="1.5 5" stroke-linecap="round"/>`).join('')}

                ${range.map(i => `<g data-part="beam" opacity="0"><rect x="${cx(i) - 3}" y="62" width="6" height="${BLADE_TOP + 8 - 62}" rx="3" fill="${url('beam')}" filter="${url('soft')}"/><rect x="${cx(i) - 0.9}" y="62" width="1.8" height="${BLADE_TOP + 8 - 62}" rx="0.9" fill="#FFFFFF"/></g>`).join('')}

                <g data-part="lock-back" opacity="0">
                  <path d="${BODY_D}" fill="rgba(0,0,0,0.55)" filter="${url('soft')}" transform="translate(0 9)"/>
                  <path d="${WINDOW_D}" fill="${url('interior')}"/>
                  <g clip-path="${url('window-clip')}">
                    <rect x="${WINDOW.x}" y="${SPRING_TOP - 5}" width="${WINDOW.w}" height="5" fill="${url('gunmetal')}" opacity="0.55"/>
                    ${range.map(i => `<rect x="${cx(i) - 9}" y="${SPRING_TOP - 1}" width="18" height="${PLUG.top - SPRING_TOP + 5}" rx="4" fill="#221C12"/>`).join('')}
                    <rect x="${WINDOW.x}" y="${PLUG.top}" width="${WINDOW.w + 20}" height="${PLUG.bottom - PLUG.top}" fill="${url('plug')}"/>
                    ${range.map(i => `<rect x="${cx(i) - 8}" y="${PLUG.top}" width="16" height="${BLADE_TOP - PLUG.top + 1}" fill="#161209"/>`).join('')}
                    <rect data-part="treasure-light" x="${WINDOW.x}" y="${WINDOW.y}" width="${WINDOW.w}" height="${WINDOW.h}" fill="${url('treasure')}" opacity="0"/>
                  </g>
                </g>

                <g clip-path="${url('above-body')}">
                  <g data-part="shackle" opacity="0">
                    <path data-part="shackle-path" d="${SHACKLE_D}" fill="none" stroke="rgba(0,0,0,0.45)" stroke-width="${SHACKLE_W + 3}" stroke-linecap="round" transform="translate(1 5)" pathLength="1" stroke-dasharray="1 1" stroke-dashoffset="1"/>
                    <path data-part="shackle-path" d="${SHACKLE_D}" fill="none" stroke="#6E4706" stroke-width="${SHACKLE_W}" stroke-linecap="round" pathLength="1" stroke-dasharray="1 1" stroke-dashoffset="1"/>
                    <path data-part="shackle-path" d="${SHACKLE_D}" fill="none" stroke="${url('shackle')}" stroke-width="${SHACKLE_W - 3}" stroke-linecap="round" pathLength="1" stroke-dasharray="1 1" stroke-dashoffset="1"/>
                    <path data-part="shackle-path" d="${SHACKLE_D}" fill="none" stroke="#FFF1C6" stroke-width="5" stroke-linecap="round" transform="translate(-3.5 -2.5)" opacity="0.85" pathLength="1" stroke-dasharray="1 1" stroke-dashoffset="1"/>
                  </g>
                </g>

                <g data-part="key">
                  <g data-part="key-nudge">
                    <g data-part="plug">
                      ${SHARDS.map(s => `
                        <g data-shard="${s.id}">
                          <g clip-path="${url('shard-' + s.id)}">
                            <use href="#${id('blade')}" fill="rgba(0,0,0,0.4)" transform="translate(0 3)"/>
                            <use href="#${id('blade')}" fill="${url('key-gold')}"/>
                            <g clip-path="${url('blade-clip')}">
                              <rect x="${TIP_X + 16}" y="${BLADE_TOP + 23}" width="${SHOULDER_X - TIP_X - 24}" height="3.4" rx="1.7" fill="rgba(96,58,0,0.55)"/>
                              <rect x="${TIP_X + 16}" y="${BLADE_TOP + 26.4}" width="${SHOULDER_X - TIP_X - 24}" height="1" fill="rgba(255,244,210,0.8)"/>
                              <use href="#${id('blade')}" fill="none" stroke="${url('bevel')}" stroke-width="3.2"/>
                              <use href="#${id('cut-faces')}" fill="none" stroke="#FFFBEA" stroke-width="2.2" stroke-linecap="round" opacity="0.95"/>
                            </g>
                            <use href="#${id('blade')}" fill="none" stroke="rgba(92,56,0,0.55)" stroke-width="0.7"/>
                            ${s.id === 'bow' ? `
                              <rect x="${SHOULDER_X - 4}" y="${HEAD.cy - 8}" width="20" height="16" rx="2" fill="${url('polish')}"/>
                              <rect x="${SHOULDER_X - 3}" y="${BLADE_TOP - 7}" width="9" height="${BLADE_BOTTOM - BLADE_TOP + 11}" rx="3" fill="${url('polish')}" stroke="rgba(92,56,0,0.6)" stroke-width="0.6"/>
                              ${[0, 5.5].map(dx => `<rect x="${SHOULDER_X + 8 + dx}" y="${HEAD.cy - 12 + dx * 0.4}" width="4" height="${24 - dx * 0.8}" rx="2" fill="${url('polish')}"/>`).join('')}
                              ${LOBES.map(l => `<circle cx="${l.x}" cy="${l.y + 3.5}" r="${l.r + 0.5}" fill="rgba(0,0,0,0.45)"/>`).join('')}
                              ${LOBES.map(l => `<circle cx="${l.x}" cy="${l.y}" r="${l.r + 1}" fill="#6E4706"/>`).join('')}
                              ${LOBES.map(l => `<circle cx="${l.x - 0.6}" cy="${l.y - 0.8}" r="${l.r + 0.2}" fill="#FFF3CC"/>`).join('')}
                              ${LOBES.map(l => `<circle cx="${l.x}" cy="${l.y}" r="${l.r - 0.7}" fill="${url('head')}"/>`).join('')}
                              ${LOBES.slice(1).map(l => `<circle cx="${l.x + (l.x - HEAD.cx) * 0.18}" cy="${l.y + (l.y - HEAD.cy) * 0.18}" r="4.2" fill="#181207"/>`).join('')}
                              <circle cx="${HEAD.cx}" cy="${HEAD.cy}" r="10.2" fill="none" stroke="rgba(92,56,0,0.6)" stroke-width="1"/>
                              <circle cx="${HEAD.cx}" cy="${HEAD.cy}" r="7.2" fill="${url('gem')}"/>
                              <path d="${sparkle(HEAD.cx - 2.2, HEAD.cy - 2.4, 3.2)}" fill="#FFFFFF" opacity="0.95"/>
                            ` : ''}
                          </g>
                        </g>
                      `).join('')}
                      <g clip-path="${url('blade-clip')}">
                        <rect data-part="glint" x="-80" y="${BLADE_TOP - 4}" width="64" height="${BLADE_BOTTOM - BLADE_TOP + 8}" fill="${url('glint')}" opacity="0" transform="skewX(-20)"/>
                        <rect data-part="turn-shade" x="${TIP_X}" y="${BLADE_TOP}" width="${SHOULDER_X - TIP_X}" height="${BLADE_BOTTOM - BLADE_TOP}" fill="#1A0F00" opacity="0"/>
                      </g>
                      <g data-part="pins" style="opacity:0">
                        ${range.map(() => `<path data-part="keypin" fill="${url('chrome')}" stroke="rgba(30,34,42,0.6)" stroke-width="0.6" d=""/>`).join('')}
                      </g>
                      ${KEY_CRACKS.map(d => `<path data-part="crack" d="${d}" fill="none" stroke="#FFF4E5" stroke-width="1.6" pathLength="1" stroke-dasharray="1 1" stroke-dashoffset="1" opacity="0"/>`).join('')}
                    </g>
                  </g>
                </g>

                <g data-part="pins" style="opacity:0">
                  ${range.map(i => `
                    <g data-part="stack">
                      <path data-part="spring-shadow" d="" fill="none" stroke="#14110B" stroke-width="2.8" stroke-linecap="round"/>
                      <path data-part="spring" d="" fill="none" stroke="#D9DEE5" stroke-width="1.5" stroke-linecap="round"/>
                      <rect data-part="driver" x="${cx(i) - PIN_W / 2}" y="120" width="${PIN_W}" height="${DRIVER_LEN}" rx="2.6" fill="${url('gunmetal')}" stroke="rgba(0,0,0,0.55)" stroke-width="0.6"/>
                    </g>
                  `).join('')}
                </g>
                <rect data-part="shear" x="${WINDOW.x + 2}" y="${SHEAR_Y - 1}" width="${WINDOW.w - 4}" height="2" rx="1" opacity="0" style="fill:#F6C453"/>

                <g data-part="lock-front" opacity="0">
                  <path d="${FRAME_D}" fill-rule="evenodd" fill="${url('body')}"/>
                  <g clip-path="${url('body-clip')}">
                    <path d="${inset(LOCK, 1)}" fill="none" stroke="#FFF0C2" stroke-width="1.6" opacity="0.5"/>
                    <path d="${inset(LOCK, 6.5)}" fill="none" stroke="#FFF0C2" stroke-width="2.2" stroke-linecap="round" stroke-dasharray="0 7.4"/>
                    <path d="${rrect(WINDOW.x - 5.5, WINDOW.y - 5.5, WINDOW.w + 11, WINDOW.h + 11, WINDOW.r + 5.5)}" fill="none" stroke="#FFF2C9" stroke-width="1.8" stroke-linecap="round" stroke-dasharray="0 6.2"/>
                    <rect data-part="body-sheen" x="-140" y="${LOCK.y - 20}" width="70" height="${LOCK.h + 40}" fill="${url('glint')}" opacity="0" transform="skewX(-22)"/>
                  </g>
                  <path d="${WINDOW_D}" fill="none" stroke="rgba(0,0,0,0.65)" stroke-width="2.4"/>
                  ${[42, 238].map(x => `<rect x="${x - 16}" y="${LOCK.y - 6}" width="32" height="10" rx="5" fill="${url('polish-h')}"/>`).join('')}
                  ${[LOCK.x + 22, LOCK.x + LOCK.w - 22].map(x => `<circle cx="${x}" cy="${LOCK.y + LOCK.h - 16}" r="4.6" fill="${url('rivet')}"/>`).join('')}
                  <text x="${LOCK_CX}" y="${LOCK.y + LOCK.h - 11.5}" text-anchor="middle" font-size="10.5" font-weight="700" letter-spacing="3.5" fill="rgba(74,44,0,0.75)">STUDIO</text>
                </g>
              </svg>

              ${range.map(i => `<span data-part="cut-glow" class="sl-okey__cut-glow" style="left:${cx(i) - 28}px;top:${BLADE_TOP + 4 - 28}px"></span>`).join('')}

              <div class="sl-okey__slots" data-part="slots-layer">
                ${range.map(i => `
                  <div data-part="slot" class="sl-okey__slot" style="left:${slotX(i)}px;top:${SLOT_TOP}px;width:${SLOT_W}px;height:${SLOT_H}px">
                    <div data-part="digit-box" class="sl-okey__digit-box"></div>
                  </div>
                `).join('')}
                ${Array.from({ length: SLOT_COUNT - 1 }, (_, i) => `<span data-part="seam" class="sl-okey__seam" style="left:${bodyX(i + 1) - 1}px;top:${BODY_TOP}px;height:${BODY_H}px"></span>`).join('')}
                <div data-part="frame" class="sl-okey__frame" style="left:${WINDOW.x}px;top:${WINDOW.y}px;width:${WINDOW.w}px;height:${WINDOW.h}px;border-radius:${WINDOW.r}px"></div>
                <div data-part="active-ring" class="sl-okey__ring" style="top:${SLOT_TOP}px;width:${SLOT_W}px;height:${SLOT_H}px"></div>
                <input data-part="input" class="sl-okey__input" style="top:${SLOT_TOP}px;height:${SLOT_H}px" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]*" maxlength="${SLOT_COUNT}" aria-label="6-digit verification code" />
              </div>

              <!-- Shatter SVG Layer -->
              <svg aria-hidden="true" class="sl-okey__svg" width="${MECH_W}" height="${MECH_H}" viewBox="0 0 ${MECH_W} ${MECH_H}">
                <defs>
                  <radialGradient id="${id('shflash')}" cx="0.5" cy="0.5" r="0.5">
                    <stop offset="0" stop-color="#FFFFFF" stop-opacity="1"/><stop offset="0.3" stop-color="#F0FDF4" stop-opacity="0.95"/><stop offset="0.6" stop-color="#4ADE80" stop-opacity="0.5"/><stop offset="1" stop-color="#22C55E" stop-opacity="0"/>
                  </radialGradient>
                  <clipPath id="${id('shbody')}"><path d="${BODY_D}"/></clipPath>
                  <g id="${id('shface')}">
                    <path d="${FRAME_D}" fill-rule="evenodd" fill="${url('body')}"/>
                    <path d="${WINDOW_D}" fill="#120E08" fill-opacity="0.94"/>
                    <path d="${WINDOW_D}" fill="none" stroke="#FFF1C8" stroke-opacity="0.7" stroke-width="2"/>
                  </g>
                  <g id="${id('shshackle')}">
                    <path d="${SHACKLE_D}" fill="none" stroke="#6E4706" stroke-width="${SHACKLE_W}" stroke-linecap="round"/>
                    <path d="${SHACKLE_D}" fill="none" stroke="${url('shackle')}" stroke-width="${SHACKLE_W - 3}" stroke-linecap="round"/>
                  </g>
                  ${SHACKLE_PIECES.map((p, k) => `<clipPath id="${id('sp' + k)}"><polygon points="${p.points}"/></clipPath>`).join('')}
                  ${LOCK_SHARDS.map((s, k) => `<clipPath id="${id('ls' + k)}"><polygon points="${s.points}"/></clipPath>`).join('')}
                </defs>
                <g data-part="lock-cracks">
                  ${LOCK_CRACKS.map((d, i) => `
                    <path data-part="lock-crack" d="${d}" fill="none" stroke="#22C55E" stroke-width="${i < 6 ? 5 : 3.2}" stroke-linecap="round" pathLength="1" stroke-dasharray="1 1" stroke-dashoffset="1" opacity="0"/>
                    <path data-part="lock-crack" d="${d}" fill="none" stroke="#F0FDF4" stroke-width="${i < 6 ? 1.8 : 1.1}" stroke-linecap="round" pathLength="1" stroke-dasharray="1 1" stroke-dashoffset="1" opacity="0"/>
                  `).join('')}
                </g>
                ${LOCK_SHARDS.map((s, k) => `<g data-part="lock-shard" data-cx="${s.cx.toFixed(1)}" data-cy="${s.cy.toFixed(1)}" opacity="0"><g clip-path="${url('shbody')}"><g clip-path="${url('ls' + k)}"><use href="#${id('shface')}"/></g><polygon points="${s.points}" fill="none" stroke="#FFF7DE" stroke-opacity="0.82" stroke-width="1.1"/></g></g>`).join('')}
                ${SHACKLE_PIECES.map((p, k) => `<g data-part="lock-shard" data-cx="${p.cx}" data-cy="${p.cy - SHACKLE_LIFT}" opacity="0"><g transform="translate(0 ${-SHACKLE_LIFT})"><g clip-path="${url('sp' + k)}"><use href="#${id('shshackle')}"/></g></g></g>`).join('')}
                <circle data-part="flash" cx="${BREAK.x}" cy="${BREAK.y}" r="145" fill="${url('shflash')}" opacity="0"/>
                <circle data-part="shockwave" cx="${BREAK.x}" cy="${BREAK.y}" r="60" fill="none" stroke="#4ADE80" stroke-width="4" opacity="0"/>
              </svg>

              <div aria-hidden="true" class="sl-okey__sparks">
                ${Array.from({ length: 48 }, () => '<span data-part="spark" class="sl-okey__spark"></span>').join('')}
              </div>
            </div>

            <div data-part="verified" class="sl-okey__verified" aria-hidden="true">
              <div data-part="seal-wrap" class="sl-okey__seal">
                <span data-part="seal-ring" class="sl-okey__seal-ring"></span>
                <span data-part="seal-ring" class="sl-okey__seal-ring"></span>
                ${Array.from({ length: SEAL_DOTS }, () => '<span data-part="seal-dot" class="sl-okey__seal-dot"></span>').join('')}
                <svg width="${SEAL_PX}" height="${SEAL_PX}" viewBox="-52 -52 104 104" overflow="visible">
                  <defs>
                    <radialGradient id="${id('vface')}" cx="-12" cy="-16" r="62" gradientUnits="userSpaceOnUse">
                      <stop offset="0" stop-color="#86EFAC"/><stop offset="0.45" stop-color="#22C55E"/><stop offset="1" stop-color="#15803D"/>
                    </radialGradient>
                  </defs>
                  <path data-part="seal-back" d="${rosette(45, 12)}" fill="#4ADE80" fill-opacity="0.28" stroke="#86EFAC" stroke-opacity="0.5"/>
                  <g data-part="seal-front">
                    <path d="${rosette(38, 12)}" fill="${url('vface')}"/>
                    <path d="${rosette(38, 12)}" fill="none" stroke="rgba(255,255,255,0.5)" stroke-width="1.2" transform="scale(0.96)"/>
                    <path data-part="seal-check" d="M-19 1 L-6 14 L20 -13" fill="none" stroke="#FFFFFF" stroke-width="7.5" stroke-linecap="round" stroke-linejoin="round" pathLength="1" stroke-dasharray="1 1" stroke-dashoffset="1"/>
                  </g>
                </svg>
              </div>
              <div data-part="verified-pill" class="sl-okey__verified-pill">Verified</div>
            </div>
          </div>
        </div>
      </div>

      <p data-part="hint" class="sl-okey__status">Every digit cuts your key${maskedEmail ? ` · ${maskedEmail}` : ''}</p>
      <button type="button" data-part="verify-btn" class="cta sl-okey__verify-btn" disabled>Verify code</button>
      <p class="sl-okey__resend">Didn’t receive a code? <button type="button" data-part="resend-btn">Resend</button></p>
      <div data-part="flight" class="sl-okey__flight" aria-hidden="true"></div>
    </div>
  `;

  const root = host.querySelector('.sl-okey');
  const q = p => root.querySelector(`[data-part="${p}"]`);
  const qa = p => Array.from(root.querySelectorAll(`[data-part="${p}"]`));
  const input = q('input');
  const verifyBtn = q('verify-btn');
  const resendBtn = q('resend-btn');
  const hintEl = q('hint');
  const banner = q('banner');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const depths = Array(SLOT_COUNT).fill(0);
  const tip = Array(SLOT_COUNT).fill(PIN_PARK);
  const len = Array(SLOT_COUNT).fill(18);
  let pinsOn = 0;
  let code = '';
  let stage = 'entry';
  let filling = false;
  let sparkAt = 0;
  let testingAnim = null;
  let previewDigits = '';
  const activeTweens = new Set();
  const pendingTimers = new Set();
  const rnd = createRandom(7);
  const sparks = qa('spark');

  function later(sec, fn) {
    const t = setTimeout(() => { pendingTimers.delete(t); fn(); }, Math.max(0, sec * 1000));
    pendingTimers.add(t);
    return t;
  }

  function tween(durSec, onStep, { delay = 0, ease = EASE.inOut2, repeat = 0, yoyo = false, onComplete } = {}) {
    if (reduce) durSec = 0.01;
    let rafId = 0;
    let dead = false;
    const obj = { kill: () => { dead = true; cancelAnimationFrame(rafId); activeTweens.delete(obj); } };
    activeTweens.add(obj);
    const startAt = performance.now() + delay * 1000;
    const durMs = Math.max(10, durSec * 1000);
    let loops = 0;
    let reverse = false;
    let segStart = startAt;
    function tick(now) {
      if (dead) return;
      if (now >= segStart) {
        const raw = Math.min(1, (now - segStart) / durMs);
        const p = reverse ? 1 - raw : raw;
        onStep(ease(p), p);
        if (raw >= 1) {
          if (repeat < 0 || loops < repeat) {
            if (yoyo) reverse = !reverse;
            loops++;
            segStart = now;
          } else {
            activeTweens.delete(obj);
            onComplete?.();
            return;
          }
        }
      }
      rafId = requestAnimationFrame(tick);
    }
    rafId = requestAnimationFrame(tick);
    return obj;
  }

  function draw() {
    qa('blade').forEach(p => p.setAttribute('d', bladePath(depths)));
    let faces = '';
    for (let i = 0; i < SLOT_COUNT; i++) {
      const dep = depths[i];
      if (dep < 0.6) continue;
      const c = cx(i);
      faces += `M${c - NOTCH_HALF_TOP + 0.8} ${BLADE_TOP + 0.6} L${c - NOTCH_HALF_FLOOR} ${(BLADE_TOP + dep).toFixed(2)} L${c + NOTCH_HALF_FLOOR} ${(BLADE_TOP + dep).toFixed(2)} `;
    }
    qa('cut-faces').forEach(p => p.setAttribute('d', faces));
    const drivers = qa('driver'), springs = qa('spring'), shadows = qa('spring-shadow'), kpins = qa('keypin');
    for (let i = 0; i < SLOT_COUNT; i++) {
      const c = cx(i), x0 = c - PIN_W / 2, x1 = c + PIN_W / 2;
      const t = tip[i];
      const split = Math.max(SPRING_TOP + DRIVER_LEN + 6, t - len[i]);
      const dTop = split - 1.2 - DRIVER_LEN;
      drivers[i]?.setAttribute('y', dTop.toFixed(2));
      const sp = springPath(c, SPRING_TOP, dTop);
      springs[i]?.setAttribute('d', sp);
      shadows[i]?.setAttribute('d', sp);
      if (kpins[i]) {
        const top = split + 1.2, sh = Math.max(top + 3, t - 4.5);
        kpins[i].setAttribute('d', `M${x0} ${top + 2.5} Q${x0} ${top} ${x0 + 2.5} ${top} H${x1 - 2.5} Q${x1} ${top} ${x1} ${top + 2.5} V${sh} L${c + 2} ${t - 0.6} Q${c} ${t + 0.6} ${c - 2} ${t - 0.6} L${x0} ${sh} Z`);
      }
    }
    qa('pins').forEach(g => { g.style.opacity = String(pinsOn); });
  }

  function burst(x, y, { count, colors, dir, spread, speed, life = 0.5, gravity = 900, size = 8 }) {
    if (reduce || !sparks.length) return;
    for (let k = 0; k < count; k++) {
      const s = sparks[sparkAt++ % sparks.length];
      const ang = ((dir + rnd.range(-spread, spread)) * Math.PI) / 180;
      const sp = rnd.range(speed[0], speed[1]);
      const vx = Math.cos(ang) * sp, vy = Math.sin(ang) * sp;
      const dur = life * rnd.range(0.7, 1.15);
      const ln = size * rnd.range(0.6, 1.3);
      s.style.setProperty('--c', rnd.pick(colors));
      s.style.width = `${ln}px`;
      tween(dur, p => {
        const tt = p * dur;
        const px = x + vx * tt;
        const py = y + vy * tt + 0.5 * gravity * tt * tt;
        const rot = (Math.atan2(vy + gravity * tt, vx) * 180) / Math.PI;
        applyTransform(s, { x: px - ln / 2, y: py - 1, rot, scaleX: 1 - p * 0.5 });
        s.style.opacity = String(1 - p * p);
      }, { ease: EASE.linear, onComplete: () => { s.style.opacity = '0'; } });
    }
  }

  function updateRing() {
    const ring = q('active-ring');
    if (!ring) return;
    const focused = document.activeElement === input && (stage === 'entry' || stage === 'retry') && code.length < SLOT_COUNT;
    ring.style.opacity = focused ? '1' : '0';
    ring.style.transform = `translateX(${slotX(Math.min(code.length, SLOT_COUNT - 1))}px) scale(${focused ? 1 : 0.92})`;
  }

  function cutNotch(i, digit) {
    const targetDepth = depthFor(digit);
    const fromDepth = depths[i];
    const beam = qa('beam')[i];
    const glow = qa('cut-glow')[i];
    const slot = qa('slot')[i];
    const c = cx(i);
    sfx.cut?.(digit);
    if (beam) {
      beam.setAttribute('opacity', '1');
      tween(0.08, p => applyTransform(beam, { scaleY: p }, [c, 62]), {
        ease: EASE.in2,
        onComplete: () => tween(0.2, p => beam.setAttribute('opacity', String(1 - p)))
      });
    }
    tween(0.18, p => {
      depths[i] = fromDepth + (targetDepth - fromDepth) * p;
      draw();
    }, { delay: 0.05, ease: EASE.out2 });
    if (glow) {
      tween(0.1, p => { glow.style.opacity = String(p); applyTransform(glow, { scale: 0.4 + 0.6 * p }); }, {
        delay: 0.05,
        onComplete: () => tween(0.38, p => { glow.style.opacity = String(1 - p); applyTransform(glow, { scale: 1 + 0.5 * p }); })
      });
    }
    if (slot) {
      tween(0.45, p => slot.style.setProperty('--cut', String(1 - p)), { delay: 0.02, ease: EASE.out2 });
    }
    tween(0.06, p => applyTransform(q('key-nudge'), { y: 1.6 * p }), { delay: 0.06, yoyo: true, repeat: 1 });
    later(0.07, () => burst(c, BLADE_TOP + targetDepth * 0.6, { count: 9, colors: HOT, dir: -90, spread: 70, speed: [130, 290], life: 0.48 }));
  }

  function uncutNotch(i) {
    const startDepth = depths[i];
    tween(0.2, p => { depths[i] = startDepth * (1 - p); draw(); }, { ease: EASE.inOut2 });
  }

  function setCode(next) {
    const clean = next.replace(/\D/g, '').slice(0, SLOT_COUNT);
    const prev = code;
    const dBoxes = qa('digit-box');
    for (let i = 0; i < SLOT_COUNT; i++) {
      if (clean[i] && clean[i] !== prev[i]) {
        dBoxes[i].innerHTML = `<span class="sl-okey__digit">${clean[i]}</span>`;
        cutNotch(i, Number(clean[i]));
      } else if (!clean[i] && prev[i]) {
        dBoxes[i].innerHTML = '';
        uncutNotch(i);
      }
    }
    code = clean;
    input.value = clean;
    verifyBtn.disabled = clean.length < SLOT_COUNT || !(stage === 'entry' || stage === 'retry');
    updateRing();
    if (clean.length === SLOT_COUNT && prev.length < SLOT_COUNT) {
      later(0.25, () => submitCode());
    }
  }

  function playFuse() {
    sfx.fuse?.();
    qa('guide').forEach(g => tween(0.2, p => g.setAttribute('opacity', String(1 - p))));
    const slots = qa('slot');
    const boxes = qa('digit-box');
    const fit = q('mech-fit');
    slots.forEach((s, i) => {
      const rStr = i === 0 ? '18px 0 0 18px' : i === SLOT_COUNT - 1 ? '0 18px 18px 0' : '0';
      s.style.borderRadius = rStr;
      tween(0.46, p => {
        s.style.left = `${slotX(i) + (bodyX(i) - slotX(i)) * p}px`;
        s.style.top = `${SLOT_TOP + (BODY_TOP - SLOT_TOP) * p}px`;
        s.style.width = `${SLOT_W + 8 * p}px`;
        s.style.height = `${SLOT_H + (BODY_H - SLOT_H) * p}px`;
      }, { delay: 0.04 + Math.abs(i - 2.5) * 0.015, ease: EASE.inOut3 });
    });
    boxes.forEach(b => tween(0.42, p => applyTransform(b, { x: 4 * p, y: -13 * p, scale: 1 - 0.28 * p }), { delay: 0.04, ease: EASE.inOut3 }));
    tween(0.4, p => root.style.setProperty('--fuse', p.toFixed(3)), { delay: 0.08 });
    tween(0.55, p => applyTransform(fit, { x: FIT.x * p, y: FIT.y * p, scale: 1 + (FIT.scale - 1) * p }), { delay: 0.04, ease: EASE.inOut3 });

    const back = q('lock-back'), front = q('lock-front'), frame = q('frame');
    tween(0.4, p => {
      back.setAttribute('opacity', String(p));
      front.setAttribute('opacity', String(p));
      applyTransform(back, { scale: 0.9 + 0.1 * p }, [LOCK_CX, LOCK_CY]);
      applyTransform(front, { scale: 0.9 + 0.1 * p }, [LOCK_CX, LOCK_CY]);
    }, { delay: 0.24, ease: EASE.backOut(1.4) });
    tween(0.28, p => { frame.style.opacity = String(p); }, { delay: 0.3 });
    const shackle = q('shackle');
    later(0.26, () => { shackle.setAttribute('opacity', '1'); });
    qa('shackle-path').forEach(sp => tween(0.42, p => sp.setAttribute('stroke-dashoffset', String(1 - p)), { delay: 0.28 }));
    tween(0.7, p => {
      const sheen = q('body-sheen');
      sheen.setAttribute('opacity', String(p < 0.8 ? 1 : (1 - p) * 5));
      sheen.setAttribute('x', String(-140 + 560 * p));
    }, { delay: 0.56 });

    later(0.35, () => {
      for (let i = 0; i < SLOT_COUNT; i++) {
        tip[i] = PIN_PARK;
        len[i] = BLADE_TOP + depths[i] - (SHEAR_Y + LOCKED_OFFSET[i]);
      }
      draw();
      tween(0.12, p => { pinsOn = p; draw(); });
      for (let i = 0; i < SLOT_COUNT; i++) {
        const dest = BLADE_TOP + depths[i];
        tween(0.34, p => { tip[i] = PIN_PARK + (dest - PIN_PARK) * p; draw(); }, { delay: i * 0.03, ease: EASE.bounceOut });
      }
    });

    later(0.84, () => {
      if (stage !== 'verifying') return;
      testingAnim = tween(0.14, p => {
        for (let i = 0; i < SLOT_COUNT; i++) tip[i] = BLADE_TOP + depths[i] - 3 * p;
        draw();
      }, { repeat: -1, yoyo: true });
    });
  }

  function playSuccess(onDone) {
    testingAnim?.kill();
    stage = 'success';
    sfx.success?.();
    const shear = q('shear'), bow = root.querySelector('[data-shard="bow"]'), plug = q('plug');
    tween(0.2, p => shear.setAttribute('opacity', String(p)));
    for (let i = 0; i < SLOT_COUNT; i++) {
      const targetLen = BLADE_TOP + depths[i] - SHEAR_Y;
      const startLen = len[i];
      const at = 0.05 + i * 0.065;
      tween(0.16, p => { len[i] = startLen + (targetLen - startLen) * p; tip[i] = BLADE_TOP + depths[i]; draw(); }, {
        delay: at,
        ease: EASE.backOut(2.1),
        onComplete: () => burst(cx(i), SHEAR_Y, { count: 3, colors: ['#FFFFFF', '#BBF7D0'], dir: -90, spread: 80, speed: [60, 130], life: 0.3, size: 5, gravity: 300 })
      });
    }
    tween(0.3, p => {
      applyTransform(plug, { scaleY: 1 - 0.42 * p }, [160, PLUG_CY]);
      applyTransform(bow, { scaleY: 1 - 0.38 * p }, [HEAD.cx, HEAD.cy]);
      q('turn-shade').setAttribute('opacity', String(0.3 * p));
    }, { delay: 0.48 });
    later(0.52, () => { shear.style.fill = '#BBF7D0'; });

    tween(0.48, p => applyTransform(q('shackle'), { y: -SHACKLE_LIFT * p }), { delay: 0.6, ease: EASE.backOut(2.2) });
    tween(0.48, p => {
      q('treasure-light').setAttribute('opacity', String(p));
      q('body-glow').setAttribute('opacity', String(0.7 * p));
      root.style.setProperty('--ok', p.toFixed(3));
    }, { delay: 0.6 });
    later(0.66, () => burst(238, 56, { count: 8, colors: OK_SPARKS, dir: -80, spread: 45, speed: [140, 260], life: 0.5, gravity: 600, size: 6 }));

    qa('lock-crack').forEach((cr, i) => {
      tween(0.32, p => { cr.setAttribute('opacity', '1'); cr.setAttribute('stroke-dashoffset', String(1 - p)); }, { delay: 0.76 + i * 0.015 });
    });
    tween(0.38, p => {
      const s = Math.sin(p * Math.PI * 10) * 3 * p;
      applyTransform(q('mech-shake'), { x: s, y: -s * 0.4 });
    }, { delay: 0.8, onComplete: () => applyTransform(q('mech-shake'), { x: 0, y: 0 }) });

    const BRK = 1.18;
    tween(0.22, p => {
      const f = q('flash');
      f.setAttribute('opacity', String(1 - p * 0.7));
      applyTransform(f, { scale: 0.25 + 1.25 * p }, [BREAK.x, BREAK.y]);
    }, { delay: BRK, ease: EASE.out2, onComplete: () => tween(0.3, p => q('flash').setAttribute('opacity', String(0.3 * (1 - p)))) });

    later(BRK + 0.02, () => {
      [q('lock-back'), q('lock-front'), q('shackle'), shear, q('body-glow'), q('treasure-light')].forEach(el => el?.setAttribute('opacity', '0'));
      q('frame').style.opacity = '0';
      qa('slot').forEach(s => { s.style.opacity = '0'; });
      qa('lock-crack').forEach(c => c.setAttribute('opacity', '0'));
      pinsOn = 0; draw();
      qa('lock-shard').forEach(el => {
        const cx0 = Number(el.dataset.cx), cy0 = Number(el.dataset.cy);
        const dx = cx0 - BREAK.x, dy = cy0 - BREAK.y, d = Math.hypot(dx, dy) || 1;
        const sp = rnd.range(240, 500), vx = (dx / d) * sp + rnd.range(-50, 50), vy = (dy / d) * sp - rnd.range(120, 260);
        const spin = rnd.range(-400, 400), life = rnd.range(0.95, 1.25);
        el.setAttribute('opacity', '1');
        tween(life, p => {
          const tt = p * life;
          el.setAttribute('transform', `translate(${(vx * tt).toFixed(1)} ${(vy * tt + 560 * tt * tt).toFixed(1)}) rotate(${(spin * tt).toFixed(1)} ${cx0} ${cy0})`);
          el.setAttribute('opacity', String(p < 0.6 ? 1 : (1 - p) / 0.4));
        }, { ease: EASE.linear });
      });
      burst(BREAK.x, BREAK.y, { count: 24, colors: OK_SPARKS, dir: -90, spread: 180, speed: [220, 480], life: 0.75, gravity: 480, size: 9 });
      tween(0.65, p => {
        const sw = q('shockwave');
        sw.setAttribute('opacity', String(1 - p));
        applyTransform(sw, { scale: 0.4 + 4 * p }, [BREAK.x, BREAK.y]);
      });
    });

    tween(0.36, p => {
      applyTransform(plug, { scaleY: 0.58 + 0.42 * p }, [160, PLUG_CY]);
      applyTransform(bow, { scaleY: 0.62 + 0.38 * p }, [HEAD.cx, HEAD.cy]);
      q('turn-shade').setAttribute('opacity', String(0.3 * (1 - p)));
    }, { delay: BRK + 0.08, ease: EASE.backOut(2) });
    tween(0.5, p => {
      applyTransform(q('key'), { x: 240 * p });
      q('key').setAttribute('opacity', String(1 - p));
    }, { delay: BRK + 0.28, ease: EASE.in2 });

    // Verified seal entrance
    const verAt = BRK + 0.22;
    later(verAt, () => {
      stage = 'verified';
      hintEl.textContent = 'Verified · key unlocked';
      hintEl.classList.add('is-ok');
      verifyBtn.textContent = 'Verified';
      q('verified').style.opacity = '1';
      tween(0.75, p => applyTransform(q('seal-wrap'), { y: SEAL_RISE * (1 - p), rot: -140 * (1 - p), scale: p }), { ease: EASE.elasticOut });
      tween(0.85, p => { q('seal-back').setAttribute('opacity', String(p)); applyTransform(q('seal-back'), { scale: 0.5 + 0.5 * p, rot: 50 * (1 - p) }, [0, 0]); }, { delay: 0.08 });
      qa('seal-ring').forEach((ring, k) => tween(0.8, p => { ring.style.opacity = String(0.8 * (1 - p)); applyTransform(ring, { scale: 0.7 + 1.6 * p }); }, { delay: 0.1 + k * 0.16 }));
      qa('seal-dot').forEach((dot, k) => {
        const a = (k / SEAL_DOTS) * Math.PI * 2 - Math.PI / 2;
        tween(0.65, p => {
          dot.style.opacity = String(1 - p);
          applyTransform(dot, { x: Math.cos(a) * 110 * p, y: Math.sin(a) * 110 * p, scale: 1 - 0.7 * p });
        }, { delay: 0.15, ease: EASE.out2 });
      });
      tween(0.36, p => q('seal-check').setAttribute('stroke-dashoffset', String(1 - p)), { delay: 0.34 });
      tween(0.5, p => {
        const pill = q('verified-pill');
        pill.style.opacity = '1';
        pill.style.clipPath = `inset(0% ${50 * (1 - p)}% 0% ${50 * (1 - p)}% round 999px)`;
      }, { delay: 0.5, ease: EASE.inOut3 });
    });

    later(verAt + 1.15, () => onDone?.());
  }

  function playFailure(attemptsLeft) {
    testingAnim?.kill();
    stage = 'failure';
    sfx.failure?.();
    const shear = q('shear'), plug = q('plug');
    hintEl.textContent = `Wrong code · ${attemptsLeft} ${attemptsLeft === 1 ? 'attempt' : 'attempts'} left`;
    hintEl.classList.add('is-err');
    verifyBtn.textContent = 'Didn’t fit';

    shear.style.fill = '#EF4444';
    tween(0.08, p => shear.setAttribute('opacity', String(p)), { repeat: 4, yoyo: true });
    tween(0.25, p => {
      root.style.setProperty('--err', p.toFixed(3));
      q('body-glow-err').setAttribute('opacity', String(0.45 * p));
    });
    for (let k = 0; k < 3; k++) {
      tween(0.08, p => applyTransform(plug, { scaleY: 1 - 0.14 * p }, [160, PLUG_CY]), { delay: 0.22 + k * 0.18, yoyo: true, repeat: 1 });
    }
    tween(0.45, p => applyTransform(q('mech-shake'), { x: Math.sin(p * Math.PI * 6) * 4 * (1 - p) }), { delay: 0.24 });

    later(0.85, () => {
      for (let i = 0; i < SLOT_COUNT; i++) {
        const sTip = tip[i];
        tween(0.22, p => { tip[i] = sTip + (PIN_PARK - 6 - sTip) * p; draw(); }, { delay: i * 0.02 });
      }
      tween(0.18, p => { pinsOn = 1 - p; draw(); }, { delay: 0.08 });
      shear.setAttribute('opacity', '0');
      qa('shackle-path').forEach(sp => tween(0.32, p => sp.setAttribute('stroke-dashoffset', String(p))));
      later(0.34, () => q('shackle').setAttribute('opacity', '0'));
      tween(0.3, p => {
        q('lock-back').setAttribute('opacity', String(1 - p));
        q('lock-front').setAttribute('opacity', String(1 - p));
        q('frame').style.opacity = String(1 - p);
        q('body-glow-err').setAttribute('opacity', String(0.45 * (1 - p)));
      }, { delay: 0.08 });

      const slots = qa('slot'), boxes = qa('digit-box');
      slots.forEach((s, i) => {
        tween(0.46, p => {
          s.style.left = `${bodyX(i) + (slotX(i) - bodyX(i)) * p}px`;
          s.style.top = `${BODY_TOP + (SLOT_TOP - BODY_TOP) * p}px`;
          s.style.width = `${SLOT_W + 8 * (1 - p)}px`;
          s.style.height = `${SLOT_H + (BODY_H - SLOT_H) * (1 - p)}px`;
        }, { delay: 0.12 + Math.abs(i - 2.5) * 0.015, ease: EASE.inOut3, onComplete: () => { s.style.borderRadius = '14px'; } });
      });
      boxes.forEach(b => tween(0.42, p => applyTransform(b, { x: 4 * (1 - p), y: -13 * (1 - p), scale: 0.72 + 0.28 * p }), { delay: 0.12, ease: EASE.inOut3 }));
      tween(0.38, p => root.style.setProperty('--fuse', (1 - p).toFixed(3)), { delay: 0.14 });
      tween(0.48, p => applyTransform(q('mech-fit'), { x: FIT.x * (1 - p), y: FIT.y * (1 - p), scale: 1 + (FIT.scale - 1) * (1 - p) }), { delay: 0.12, ease: EASE.inOut3 });
      qa('guide').forEach(g => tween(0.28, p => g.setAttribute('opacity', String(p)), { delay: 0.5 }));
    });

    later(1.42, () => {
      for (let k = SLOT_COUNT - 1; k >= 0; k--) {
        const delay = (SLOT_COUNT - 1 - k) * 0.06;
        later(delay, () => {
          qa('digit-box')[k].innerHTML = '';
          uncutNotch(k);
        });
      }
      code = '';
      input.value = '';
    });

    later(1.9, () => {
      tween(0.35, p => root.style.setProperty('--err', (1 - p).toFixed(3)));
      stage = 'retry';
      input.disabled = false;
      verifyBtn.disabled = true;
      verifyBtn.textContent = 'Verify code';
      hintEl.classList.remove('is-err');
      hintEl.textContent = 'Check the digits and try again';
      input.focus();
      updateRing();
    });
  }

  async function submitCode() {
    if (code.length < SLOT_COUNT || !(stage === 'entry' || stage === 'retry')) return;
    stage = 'verifying';
    input.disabled = true;
    input.blur();
    verifyBtn.disabled = true;
    verifyBtn.textContent = 'Verifying…';
    hintEl.classList.remove('is-err');
    hintEl.textContent = 'The pins are testing your key…';
    updateRing();
    playFuse();

    const minTestMs = 1050;
    const t0 = performance.now();
    let res;
    try {
      res = await onVerifyCode?.(code);
    } catch (err) {
      res = { ok: false, attemptsLeft: 0, error: err?.message || 'Verification failed.' };
    }
    const wait = Math.max(0, minTestMs - (performance.now() - t0));
    later(wait / 1000, () => {
      if (res?.ok) {
        playSuccess(() => onSuccessDone?.(res));
      } else if (res?.attemptsLeft > 0) {
        playFailure(res.attemptsLeft);
      } else {
        testingAnim?.kill();
        stage = 'retry';
        input.disabled = false;
        hintEl.textContent = res?.error || 'Code expired. Click Resend.';
        hintEl.classList.add('is-err');
        verifyBtn.textContent = 'Verify code';
      }
    });
  }

  function showBanner(digits) {
    previewDigits = String(digits || '').replace(/\D/g, '').slice(0, 6);
    if (!previewDigits) {
      banner.hidden = true;
      return;
    }
    q('banner-digits').innerHTML = previewDigits.split('').map(d => `<span data-part="bdigit">${d}</span>`).join('');
    banner.hidden = false;
    banner.style.opacity = '0';
    tween(0.5, p => {
      banner.style.opacity = String(p);
      applyTransform(banner, { y: -42 * (1 - p), scale: 0.94 + 0.06 * p });
    }, { ease: EASE.backOut(1.3) });
  }

  function fillFromBanner() {
    if (filling || !previewDigits || !(stage === 'entry' || stage === 'retry')) return;
    filling = true;
    const bDigits = qa('bdigit');
    const boxes = qa('digit-box');
    const flight = q('flight');
    const rr = root.getBoundingClientRect();
    const scale = rr.width / Math.max(1, root.offsetWidth);
    const rel = r => ({ x: (r.left + r.width / 2 - rr.left) / scale, y: (r.top + r.height / 2 - rr.top) / scale });
    if (code) setCode('');
    previewDigits.split('').forEach((d, i) => {
      later(0.06 + i * 0.16, () => {
        if (!bDigits[i] || !boxes[i]) return;
        const from = rel(bDigits[i].getBoundingClientRect());
        const to = rel(boxes[i].getBoundingClientRect());
        const el = document.createElement('span');
        el.className = 'sl-okey__flyer';
        el.textContent = d;
        flight.appendChild(el);
        bDigits[i].style.opacity = '0.15';
        tween(0.32, p => {
          const ep = EASE.inOut2(p);
          const x = from.x + (to.x - from.x) * ep;
          const y = from.y + (to.y - from.y) * EASE.backIn(1.2)(p);
          applyTransform(el, { x, y, scale: 1 + 0.35 * Math.sin(p * Math.PI), rot: (i % 2 ? 10 : -10) * Math.sin(p * Math.PI) });
        }, {
          ease: EASE.linear,
          onComplete: () => {
            el.remove();
            setCode(code + d);
            if (i === SLOT_COUNT - 1) filling = false;
          }
        });
      });
    });
    later(0.06 + 5 * 0.16 + 0.25, () => {
      tween(0.32, p => { banner.style.opacity = String(1 - p); applyTransform(banner, { y: -32 * p }); }, { onComplete: () => { banner.hidden = true; } });
    });
  }

  // Wire interactions
  q('slots-layer')?.addEventListener('pointerdown', () => {
    if (stage === 'entry' || stage === 'retry') { input.focus(); updateRing(); }
  });
  input.addEventListener('focus', updateRing);
  input.addEventListener('blur', updateRing);
  input.addEventListener('input', () => { if (!filling) setCode(input.value); });
  input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); submitCode(); } });
  verifyBtn.addEventListener('click', submitCode);
  banner.addEventListener('click', fillFromBanner);
  resendBtn.addEventListener('click', async () => {
    if (stage !== 'entry' && stage !== 'retry') return;
    resendBtn.disabled = true;
    const r = await onResend?.().catch(() => null);
    resendBtn.disabled = false;
    if (r?.previewCode) showBanner(r.previewCode);
    hintEl.classList.remove('is-err');
    hintEl.textContent = r?.delivery === 'email' ? `Fresh code sent to ${r.maskedEmail || 'your email'}` : 'Fresh code ready';
  });

  // Opening blank-key glide + glint sweep
  tween(0.75, p => applyTransform(q('key'), { x: 170 * (1 - p) }), { delay: 0.08, ease: EASE.expoOut });
  tween(0.65, p => {
    const gl = q('glint');
    gl.setAttribute('opacity', String(p < 0.85 ? 1 : (1 - p) * 6));
    gl.setAttribute('x', String(-80 + 460 * p));
  }, { delay: 0.45 });
  later(0.18, () => input.focus({ preventScroll: true }));

  return {
    showBanner,
    destroy() {
      pendingTimers.forEach(t => clearTimeout(t));
      activeTweens.forEach(tw => tw.kill());
      host.innerHTML = '';
    }
  };
}
