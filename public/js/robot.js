// Sprocket: the resident hover-robot. Original character, drawn inline as SVG.
// Its face is a screen, so expressions are just different glyphs on that screen.
// It can wear other avatars and outfits (looks.js); dress() changes every copy at once.
import { AVATARS, OUTFITS } from './looks.js';

// Built for the chosen avatar and outfit (looks.js). The eyes and mouth (.rb-look), chest LEDs
// and effects are shared by every avatar.
const outfitArt = (id, slot) => (OUTFITS[id] && OUTFITS[id].slot === slot ? OUTFITS[id].art : '');
export function robotSVG(look = {}) {
  const a = AVATARS[look.avatar] || AVATARS.sprocket;
  const hat = OUTFITS[look.hat];
  const antenna = a.antenna && !(hat && hat.hideAntenna);
  const fixed = a.eye ? ` fixed-eye${a.glow ? ' glow-eye' : ''}" style="--eye:${a.eye};--mouth:${a.mouth || a.eye};--pip:${a.pip || '#0c1120'}` : '';
  return `
<svg viewBox="-8 -10 136 142" class="robot skin-${look.avatar || 'sprocket'}${fixed}" data-eyes="normal" data-mouth="smile" data-anim="hover" aria-hidden="true">
  <defs>
    <linearGradient id="rbMetal" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#f6f7fd"/><stop offset=".55" stop-color="#d3d8ea"/><stop offset="1" stop-color="#a3abc6"/>
    </linearGradient>
    <radialGradient id="rbThrust" cx=".5" cy=".15" r=".85">
      <stop offset="0" stop-color="#ffffff"/><stop offset=".35" stop-color="var(--face)"/><stop offset="1" stop-color="var(--face)" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="rbScreen" cx=".5" cy=".4" r=".75">
      <stop offset="0" stop-color="#1d2944"/><stop offset="1" stop-color="#0c1120"/>
    </radialGradient>
  </defs>
  <g class="rb-float">
    ${a.thrust ? '<ellipse class="rb-thrust" cx="60" cy="121" rx="8" ry="11" fill="url(#rbThrust)"/>' : ''}
    <g class="rb-body">
      ${a.behind || ''}
      ${a.body}
      <rect x="45" y="97" width="30" height="9" rx="4" fill="${a.panel || '#141b2e'}"/>
      <g class="rb-leds">
        <rect x="47.5" y="99.5" width="4" height="4" rx="1.2"/><rect x="53" y="99.5" width="4" height="4" rx="1.2"/>
        <rect x="58.5" y="99.5" width="4" height="4" rx="1.2"/><rect x="64" y="99.5" width="4" height="4" rx="1.2"/>
        <rect x="69.5" y="99.5" width="4" height="4" rx="1.2"/>
      </g>
    </g>
    <g class="rb-head">
      ${a.neck || ''}
      <g class="rb-antenna"${antenna ? '' : ' style="display:none"'}>
        <path d="M60 22 V9" stroke="#7a83a4" stroke-width="3" stroke-linecap="round"/>
        <circle class="rb-bulb" cx="60" cy="6" r="5.5"/>
      </g>
      ${a.back || ''}
      ${a.shell}
      <g class="rb-look">
        <g class="e e-normal"><rect class="lid" x="39.5" y="43" width="11" height="16" rx="5.5"/><rect class="lid" x="69.5" y="43" width="11" height="16" rx="5.5"/></g>
        <g class="e e-wide"><circle cx="45" cy="51" r="8.5"/><circle cx="75" cy="51" r="8.5"/><circle class="pip" cx="45" cy="51" r="3"/><circle class="pip" cx="75" cy="51" r="3"/></g>
        <g class="e e-happy s"><path d="M38 55 Q45 44 52 55"/><path d="M68 55 Q75 44 82 55"/></g>
        <g class="e e-sad s"><path d="M38 50 Q45 57 52 50"/><path d="M68 50 Q75 57 82 50"/></g>
        <g class="e e-half"><rect x="38.5" y="50" width="13" height="6" rx="3"/><rect x="68.5" y="50" width="13" height="6" rx="3"/></g>
        <g class="e e-closed s"><path d="M38 53 H52"/><path d="M68 53 H82"/></g>
        <g class="e e-x s"><path d="M40 46 L50 56 M50 46 L40 56"/><path d="M70 46 L80 56 M80 46 L70 56"/></g>
        <g class="e e-star"><path d="M45 42 L47.6 48.4 L54.5 48.9 L49.2 53.3 L50.9 60 L45 56.3 L39.1 60 L40.8 53.3 L35.5 48.9 L42.4 48.4 Z"/><path d="M75 42 L77.6 48.4 L84.5 48.9 L79.2 53.3 L80.9 60 L75 56.3 L69.1 60 L70.8 53.3 L65.5 48.9 L72.4 48.4 Z"/></g>
        <g class="e e-heart"><path d="M45 59 C36 52 37 44 42 44 C44 44 45 46 45 47 C45 46 46 44 48 44 C53 44 54 52 45 59 Z"/><path d="M75 59 C66 52 67 44 72 44 C74 44 75 46 75 47 C75 46 76 44 78 44 C83 44 84 52 75 59 Z"/></g>
        <g class="e e-spiral s"><path d="M45 51 m0 0 a2 2 0 1 1 2 2 a4 4 0 1 1 -4 -5 a6 6 0 1 1 6 7"/><path d="M75 51 m0 0 a2 2 0 1 1 -2 2 a4 4 0 1 1 4 -5 a6 6 0 1 1 -6 7"/></g>
        <g class="e e-worried"><rect x="40" y="46" width="10" height="13" rx="5"/><rect x="70" y="46" width="10" height="13" rx="5"/><path class="s2" d="M37 42 L51 39"/><path class="s2" d="M83 42 L69 39"/></g>
        <path class="m m-smile s" d="M52 65 Q60 71 68 65"/>
        <path class="m m-grin" d="M50 63 Q60 76 70 63 Z"/>
        <path class="m m-flat s" d="M53 67 H67"/>
        <ellipse class="m m-o" cx="60" cy="67" rx="3.6" ry="4.2"/>
        <path class="m m-wave s" d="M49 67 q2.75 -3.5 5.5 0 t5.5 0 t5.5 0 t5.5 0"/>
        <path class="m m-frown s" d="M52 69 Q60 63 68 69"/>
        <g class="rb-blush"><rect x="29" y="60" width="8" height="3.4" rx="1.7"/><rect x="83" y="60" width="8" height="3.4" rx="1.7"/></g>
      </g>
      ${a.front || ''}${a.over || ''}
      ${outfitArt(look.face, 'face')}
      <rect class="rb-scan" x="22" y="29" width="76" height="4" fill="var(--face)" opacity="0"/>
      <path class="rb-sweat" d="M108 26 Q114 36 108 40 Q102 36 108 26 Z" fill="#8fd8ff"/>
      <text class="rb-fx rb-q" x="100" y="16">?</text>
      <text class="rb-fx rb-bang" x="101" y="16">!</text>
      <g class="rb-fx rb-notes"><text x="100" y="22">♪</text><text x="10" y="18">♫</text></g>
      <g class="rb-fx rb-bolts"><path d="M4 30 L14 40 L8 42 L20 56"/><path d="M116 30 L106 40 L112 42 L100 56"/><path d="M40 4 L48 14 L43 15 L52 24"/><path d="M80 4 L72 14 L77 15 L68 24"/></g>
      <g class="rb-fx rb-zzz"><text x="98" y="24">z</text><text x="105" y="12">z</text><text x="112" y="0">Z</text></g>
      ${outfitArt(look.hat, 'hat')}
    </g>
    ${outfitArt(look.neck, 'neck')}
    <!-- arms come last, so a wave or a cheer goes in front of the head, never behind it -->
    <g class="rb-arms">
      <g class="rb-arm rb-arm-l">
        <path d="M42 95 Q29 99 27 110" stroke="${a.arm}" stroke-width="4.5" fill="none" stroke-linecap="round"/>
        <circle cx="27" cy="111" r="5" fill="${a.hand}" stroke="${a.handLine}" stroke-width="2"/>
      </g>
      <g class="rb-arm rb-arm-r">
        <path d="M78 95 Q91 99 93 110" stroke="${a.arm}" stroke-width="4.5" fill="none" stroke-linecap="round"/>
        <circle cx="93" cy="111" r="5" fill="${a.hand}" stroke="${a.handLine}" stroke-width="2"/>
      </g>
    </g>
  </g>
</svg>`;
}

// eyes / mouth / screen colour / body animation / extra effect
const MOODS = {
  idle:      { eyes: 'normal',  mouth: 'smile', face: '#6ff3ff', anim: 'hover' },
  pumped:    { eyes: 'happy',   mouth: 'smile', face: '#7dffc4', anim: 'bounce', blush: 1 },
  happy:     { eyes: 'happy',   mouth: 'grin',  face: '#7dffc4', anim: 'hop', blush: 1 },
  ecstatic:  { eyes: 'star',    mouth: 'grin',  face: '#ffe27a', anim: 'flip', blush: 1, rainbow: 1 },
  love:      { eyes: 'heart',   mouth: 'grin',  face: '#ff9ad5', anim: 'hop', blush: 1 },
  impressed: { eyes: 'wide',    mouth: 'o',     face: '#ffe27a', anim: 'hop' },
  excited:   { eyes: 'wide',    mouth: 'grin',  face: '#9dffea', anim: 'buzz' },
  focus:     { eyes: 'normal',  mouth: 'flat',  face: '#6ff3ff', anim: 'lean' },
  meh:       { eyes: 'half',    mouth: 'flat',  face: '#8fb3c9', anim: 'hover' },
  confused:  { eyes: 'normal',  mouth: 'wave',  face: '#c9a6ff', anim: 'tilt', fx: 'q' },
  alarm:     { eyes: 'wide',    mouth: 'o',     face: '#ffb36b', anim: 'startle', fx: 'bang' },
  flinch:    { eyes: 'closed',  mouth: 'wave',  face: '#ff9a6b', anim: 'shake' },
  panic:     { eyes: 'worried', mouth: 'wave',  face: '#ff6a4a', anim: 'jitter', sweat: 1, alarm: 1 },
  dizzy:     { eyes: 'spiral',  mouth: 'wave',  face: '#d0a6ff', anim: 'spin' },
  dance:     { eyes: 'happy',   mouth: 'grin',  face: '#ffe27a', anim: 'dance', fx: 'notes', rainbow: 1, blush: 1 },
  sad:       { eyes: 'x',       mouth: 'frown', face: '#6f8fd8', anim: 'slump' },
  bored:     { eyes: 'half',    mouth: 'flat',  face: '#9aa7bd', anim: 'sag' },
  sleep:     { eyes: 'closed',  mouth: 'flat',  face: '#56658a', anim: 'sleep', fx: 'zzz', dim: 1 },
  startle:   { eyes: 'wide',    mouth: 'o',     face: '#ffffff', anim: 'startle', fx: 'bang' },
  zapped:    { eyes: 'x',       mouth: 'wave',  face: '#fff36b', anim: 'zap', fx: 'bolts', alarm: 1 },
  wave:      { eyes: 'happy',   mouth: 'smile', face: '#6ff3ff', anim: 'hover', act: 'wave', blush: 1 },
  charged:   { eyes: 'happy',   mouth: 'grin',  face: '#9dffea', anim: 'bounce', blush: 1 },
  overdrive: { eyes: 'star',    mouth: 'grin',  face: '#bff6ff', anim: 'overdrive', fx: 'bolts', rainbow: 1, blush: 1 },
};

const IDLE_ACTS = ['wave', 'notes', 'antenna', 'scan', 'peek', 'blink2'];
const rand = (a, b) => a + Math.random() * (b - a);

// What every robot on screen wears: { avatar, hat, face, neck }.
let currentLook = {};
const ALL = new Set();
export function dress(look) {
  currentLook = { ...look };
  for (const r of ALL) {
    const charge = r.charge;
    r.build();
    r.apply(true);
    if (charge) r.setCharge(charge.v, charge.over);
  }
}

export class Robot {
  static count = 0;
  constructor(el, opts = {}) {
    // Gradient ids must be unique per copy, or a copy on a hidden screen breaks the others.
    this.uid = 'r' + (++Robot.count);
    this.el = el;
    this.build();
    ALL.add(this);
    this.base = 'idle';
    this.temp = null;
    this.tempUntil = 0;
    this.shown = '';
    this.hype = 35;
    this.lastActive = performance.now();
    this.nextIdle = this.lastActive + rand(4000, 7000);
    this.nextWander = 0;
    this.wanderPoint = null;
    this.glancePoint = null;
    this.glanceUntil = 0;
    this.boredLevel = 0;
    this.allowBored = opts.allowBored ?? true;
    this.getFocus = opts.getFocus || (() => null);
    this.getWanderPoint = opts.getWanderPoint || (() => null);
    this.onBored = opts.onBored || (() => {});
    this.onWake = opts.onWake || (() => {});
    this.setHype(this.hype);
    this.apply();
  }

  // Draw (or redraw, after a change of clothes) the SVG.
  build() {
    this.el.innerHTML = robotSVG(currentLook).replace(/rb(Metal|Thrust|Screen)/g, (m) => m + this.uid);
    this.svg = this.el.querySelector('svg');
    this.lookEl = this.svg.querySelector('.rb-look');
    this.headEl = this.svg.querySelector('.rb-head');
    this.leds = [...this.svg.querySelectorAll('.rb-leds rect')];
    this.chargeKey = this.lookKey = this.shown = '';
  }

  // ----- moods -----
  setBase(m) { this.base = m; }
  react(m, ms = 1200) { this.temp = m; this.tempUntil = performance.now() + ms; this.apply(true); }
  current() {
    if (this.temp && performance.now() < this.tempUntil) return this.temp;
    this.temp = null;
    if (this.canBeBored()) {
      if (this.boredLevel === 2) return 'sleep';
      if (this.boredLevel === 1) return 'bored';
    }
    return this.base;
  }
  // Never doze off mid-crisis or mid-word.
  canBeBored() { return !['panic', 'sad', 'excited', 'focus', 'charged', 'overdrive'].includes(this.base); }
  apply(force) {
    const name = this.current();
    if (name === this.shown && !force) return;
    this.shown = name;
    const m = MOODS[name] || MOODS.idle;
    const d = this.svg.dataset;
    d.eyes = m.eyes; d.mouth = m.mouth; d.fx = m.fx || '';
    if (d.anim !== m.anim || force) { d.anim = ''; void this.svg.getBoundingClientRect(); d.anim = m.anim; }
    if (m.act) this.act(m.act);
    this.svg.classList.toggle('blush', !!m.blush);
    this.svg.classList.toggle('rainbow', !!m.rainbow);
    this.svg.classList.toggle('sweat', !!m.sweat);
    this.svg.classList.toggle('dim', !!m.dim);
    this.svg.classList.toggle('alarm', !!m.alarm);
    this.svg.style.setProperty('--face', m.face);
  }
  act(name, ms = 1400) {
    this.svg.dataset.act = name;
    clearTimeout(this.actTimer);
    this.actTimer = setTimeout(() => { this.svg.dataset.act = ''; }, ms);
  }

  // ----- hype: how well things are going (drives its moods) -----
  setHype(v) { this.hype = Math.max(0, Math.min(100, v)); }
  addHype(d) { this.setHype(this.hype + d); }

  // ----- battery (chest LEDs): the combo meter, 0-100 -----
  setCharge(v, over = false) {
    this.charge = { v, over };
    const lit = over ? 5 : Math.ceil(Math.max(0, Math.min(100, v)) / 20 - 0.05);
    const key = lit + (over ? '!' : '');
    if (key === this.chargeKey) return;
    this.chargeKey = key;
    this.leds.forEach((l, i) => l.classList.toggle('on', i < lit));
    this.svg.classList.toggle('charged', !over && v >= 60);
    this.svg.classList.toggle('overdrive', over);
  }

  // ----- attention -----
  poke() {
    const now = performance.now();
    const was = this.boredLevel;
    this.lastActive = now;
    this.boredLevel = 0;
    if (was) { this.react('startle', 650); this.onWake(was); }
  }
  glance(point, ms = 1200) { this.glancePoint = point; this.glanceUntil = performance.now() + ms; }

  lookAt(pt) {
    let dx = 0, dy = 0;
    if (pt) {
      const r = this.svg.getBoundingClientRect();
      if (!r.width) return;
      const cx = r.left + r.width / 2, cy = r.top + r.height * 0.4;
      const vx = pt.x - cx, vy = pt.y - cy;
      const d = Math.hypot(vx, vy) || 1;
      const k = Math.min(1, d / 220);
      dx = (vx / d) * 8 * k;
      dy = (vy / d) * 5.5 * k;
    }
    const key = dx.toFixed(1) + ',' + dy.toFixed(1);
    if (key === this.lookKey) return;
    this.lookKey = key;
    this.lookEl.style.transform = `translate(${dx}px, ${dy}px)`;
    this.headEl.style.transform = `rotate(${dx * 0.7}deg)`;
  }

  tick(now) {
    if (!this.el.offsetParent) return; // hidden screen
    // boredom: bored after 20s with nothing happening, asleep after 45s
    if (this.allowBored && this.canBeBored()) {
      const idle = now - this.lastActive;
      const lvl = idle > 45000 ? 2 : idle > 20000 ? 1 : 0;
      if (lvl > this.boredLevel) { this.boredLevel = lvl; this.onBored(lvl); }
    } else this.boredLevel = 0;
    this.setHype(this.hype + (35 - this.hype) * 0.0015); // drift back to neutral
    this.apply();

    // where to look
    const mood = this.shown;
    let pt = null;
    if (mood === 'sleep' || mood === 'sad') pt = null;
    else if (this.glancePoint && now < this.glanceUntil) pt = this.glancePoint;
    else {
      pt = this.getFocus();
      if (!pt) {
        if (now > this.nextWander) {
          this.wanderPoint = Math.random() < 0.35 ? null : this.getWanderPoint();
          this.nextWander = now + rand(1400, 3600);
        }
        pt = this.wanderPoint;
      }
    }
    this.lookAt(pt);

    // little idle bits of business
    if (now > this.nextIdle) {
      this.nextIdle = now + rand(5000, 10000);
      if (['idle', 'pumped', 'meh', 'bored'].includes(mood)) {
        const a = mood === 'bored' ? (Math.random() < 0.6 ? 'yawn' : 'peek') : IDLE_ACTS[Math.floor(Math.random() * IDLE_ACTS.length)];
        this.act(a, a === 'yawn' ? 1800 : 1500);
        if (a === 'peek' || a === 'scan') this.glance(this.getWanderPoint(), 900);
      }
    }
  }
}
