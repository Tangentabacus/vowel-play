// Tiny synthesized sound kit: no audio files to download.
export class Sfx {
  constructor() { this.enabled = true; this.ctx = null; }
  ensure() {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.35;
      this.master.connect(this.ctx.destination);
    }
    // iOS suspends (or 'interrupts') audio until a touch, and again after backgrounding.
    if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
    return this.ctx;
  }
  // Call from a touchend/click: plays one silent sample so iOS Safari unlocks audio.
  unlock() {
    const ctx = this.ensure(); if (!ctx || this.unlocked) return;
    const src = ctx.createBufferSource(); src.buffer = ctx.createBuffer(1, 1, 22050);
    src.connect(ctx.destination); src.start(0);
    if (ctx.state === 'running') this.unlocked = true;
  }
  tone(freq, { at = 0, dur = 0.12, type = 'sine', vol = 0.5, slide = 0 } = {}) {
    const ctx = this.ensure(); if (!ctx) return;
    const t = ctx.currentTime + at;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t); o.stop(t + dur + 0.02);
  }
  noise({ at = 0, dur = 0.3, vol = 0.3, freq = 900, q = 0.8 } = {}) {
    const ctx = this.ensure(); if (!ctx) return;
    const t = ctx.currentTime + at;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource(); src.buffer = buf;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.value = vol;
    src.connect(f).connect(g).connect(this.master);
    src.start(t);
  }
  select(n) { this.tone(392 * Math.pow(2, Math.min(n, 14) / 12), { dur: 0.08, type: 'triangle', vol: 0.35 }); }
  deselect() { this.tone(300, { dur: 0.06, type: 'triangle', vol: 0.2 }); }
  invalid() { this.tone(150, { dur: 0.16, type: 'square', vol: 0.12, slide: 0.8 }); }
  word(len) {
    const notes = [0, 4, 7, 12, 16, 19, 24];
    const k = Math.min(notes.length, Math.max(2, len - 1));
    for (let i = 0; i < k; i++) this.tone(523 * Math.pow(2, notes[i] / 12), { at: i * 0.055, dur: 0.18, type: 'triangle', vol: 0.3 });
  }
  gem() { [0, 7, 12, 19].forEach((s, i) => this.tone(880 * Math.pow(2, s / 12), { at: i * 0.04, dur: 0.25, vol: 0.18 })); }
  // a spark arrives: crackle + electric hum
  spark() { for (let i = 0; i < 5; i++) this.noise({ at: i * 0.045 + Math.random() * 0.02, dur: 0.05, vol: 0.28, freq: 3000 + Math.random() * 3000, q: 2 }); this.tone(120, { dur: 0.35, type: 'square', vol: 0.05 }); }
  // a spark shorts out a tile
  fry() { this.tone(180, { dur: 0.14, type: 'sawtooth', vol: 0.08, slide: 0.4 }); this.noise({ dur: 0.12, vol: 0.2, freq: 4200, q: 1.2 }); }
  // a tile blows out under a spark
  shatter() { this.noise({ dur: 0.25, vol: 0.32, freq: 2600, q: 0.7 }); this.tone(1700, { dur: 0.12, type: 'triangle', vol: 0.08, slide: 0.5 }); this.tone(90, { dur: 0.2, type: 'sine', vol: 0.25, slide: 0.5 }); }
  // the big one: robot gets zapped
  zap() { this.tone(70, { dur: 0.8, type: 'sawtooth', vol: 0.16, slide: 1.6 }); for (let i = 0; i < 10; i++) this.noise({ at: i * 0.06, dur: 0.07, vol: 0.4, freq: 2000 + Math.random() * 5000, q: 1.5 }); this.tone(1400, { at: 0.05, dur: 0.6, type: 'square', vol: 0.05, slide: 0.15 }); }
  scramble() { for (let i = 0; i < 6; i++) this.noise({ at: i * 0.05, dur: 0.08, vol: 0.18, freq: 1200 + i * 300, q: 3 }); }
  levelUp() { [0, 4, 7, 12, 7, 12, 16].forEach((s, i) => this.tone(523 * Math.pow(2, s / 12), { at: i * 0.08, dur: 0.22, type: 'triangle', vol: 0.3 })); }
  // a combo link: a rising electric blip, higher with each link
  charge(chain) { const f = 520 * Math.pow(2, Math.min(chain, 9) / 12); this.tone(f, { dur: 0.09, type: 'square', vol: 0.07 }); this.tone(f * 1.5, { at: 0.06, dur: 0.12, type: 'triangle', vol: 0.12 }); this.noise({ dur: 0.05, vol: 0.12, freq: 5000, q: 2 }); }
  // battery full: a big power-up sweep
  overdrive() {
    this.tone(160, { dur: 0.55, type: 'sawtooth', vol: 0.12, slide: 8 });
    [0, 4, 7, 12, 16, 19, 24].forEach((s, i) => this.tone(659 * Math.pow(2, s / 12), { at: 0.3 + i * 0.05, dur: 0.2, type: 'square', vol: 0.06 }));
    for (let i = 0; i < 6; i++) this.noise({ at: 0.35 + i * 0.05, dur: 0.06, vol: 0.22, freq: 3000 + Math.random() * 4000, q: 1.5 });
  }
  alarm() { this.tone(880, { dur: 0.1, type: 'square', vol: 0.08 }); }
  gameOver() { [7, 4, 0, -5].forEach((s, i) => this.tone(392 * Math.pow(2, s / 12), { at: i * 0.16, dur: 0.35, type: 'triangle', vol: 0.3 })); }
}
