/* ---------- the play journal, and field reports ----------
   An anonymous tally kept in this browser: how often and how long the game is played, how far
   games get and how they end, how words are made, when each milestone first came, and where play
   last stopped. A random id, dates without times, no names, and never the words themselves (only
   their lengths). Nothing leaves the browser unless the player sends it, as a public GitHub issue
   they read before submitting. A GitHub Action turns those issues into the public stats page
   (see tools/build-stats.cjs). Players can switch it off in Stats. */
import { store } from './store.js';

export const GAME_VERSION = 'v1.6';
const KEY = 'journal';
const today = () => new Date().toISOString().slice(0, 10);
const median = (a) => { if (!a.length) return 0; const b = [...a].sort((x, y) => x - y); return b[Math.floor(b.length / 2)]; };

function device() {
  const touch = matchMedia('(pointer: coarse)').matches;
  const short = Math.min(screen.width, screen.height);
  return {
    device: !touch ? 'desktop' : short < 500 ? 'phone' : 'tablet',
    installed: matchMedia('(display-mode: standalone)').matches || navigator.standalone === true,
  };
}

export class Journal {
  constructor(settings) {
    this.settings = settings;
    this.sessionSec = 0;
    this.saveT = 0;
    this.load();
  }
  get on() { return this.settings.reports !== false; }

  load() {
    let J = store.get(KEY, null);
    if (!J || J.v !== 1) {
      J = { v: 1, id: 'p' + Math.random().toString(36).slice(2, 10), since: today(), sessions: 0, playSec: 0, openSec: 0,
        lens: [], days: [], games: [], firsts: {}, counts: {}, stop: null, errors: { n: 0, last: '' }, reports: 0, device: null };
    }
    this.J = J;
  }
  save() { if (this.on) store.set(KEY, this.J); }

  sessionStart() {
    if (!this.on) return;
    const J = this.J;
    J.sessions++;
    if (!J.days.includes(today())) { J.days.push(today()); if (J.days.length > 120) J.days.shift(); }
    J.device = device();
    this.save();
  }

  first(k) { if (this.J.firsts[k] == null) this.J.firsts[k] = Math.round(this.J.playSec / 60); }
  bump(k, n = 1) { const c = this.J.counts; c[k] = (c[k] || 0) + n; }
  current() { const g = this.J.games[this.J.games.length - 1]; return g && !g.end ? g : null; }
  newGame(mode) {
    this.J.games.push({ mode, on: today(), min: 0, lvl: 1, words: 0, best: 0, score: 0, end: null });
    if (this.J.games.length > 12) this.J.games.shift();
  }

  track(ev, d = {}) {
    if (!this.on) return;
    const g = this.current();
    switch (ev) {
      case 'start':
        if (g) g.end = 'abandoned';
        this.newGame(d.mode); this.bump('games:' + d.mode); this.first('game'); break;
      case 'resume':
        if (!g || g.mode !== d.mode) this.newGame(d.mode);
        this.bump('resumes'); break;
      case 'word':
        if (g) { g.words++; g.best = Math.max(g.best, d.len); g.score = d.score; }
        this.bump('words'); this.bump('letters', d.len); this.bump('len:' + Math.min(d.len, 10)); this.bump('input:' + d.input);
        this.first('word'); if (d.len >= 6) this.first('len6'); if (d.len >= 8) this.first('len8');
        if (d.sparks) { this.bump('grounded', d.sparks); this.first('grounded'); }
        for (const k of d.gems) this.bump('gemUsed:' + k);
        break;
      case 'invalid': this.bump('invalid'); break;
      case 'gem': this.bump('gem:' + d.kind); this.first('gem:' + d.kind); break;
      case 'level': if (g) g.lvl = Math.max(g.lvl, d.level); if (d.level <= 25) this.first('level' + d.level); break;
      case 'bonus': this.bump('bonus'); this.first('bonus'); break;
      case 'stash': this.bump('stash'); this.first('stash'); break;
      case 'stashDone': this.bump('stashDone'); this.first('stashDone'); break;
      case 'scramble': this.bump('scramble'); this.first('scramble'); break;
      case 'spark': this.bump('sparks'); break;
      case 'zapped':
        if (g) { g.end = 'zapped'; g.lvl = Math.max(g.lvl, d.level); g.score = d.score; }
        this.bump('zapped:' + d.mode); this.first('zapped'); break;
      case 'intro': this.bump('intro:' + d.how); break;
      case 'error': this.J.errors.n++; this.J.errors.last = String(d.msg || '').slice(0, 140); break;
    }
    this.save();
  }

  // every frame: time open, time actually playing
  tick(dt, playing, state) {
    if (!this.on || document.hidden) return;
    this.J.openSec += dt;
    this.sessionSec += dt;
    if (playing) {
      this.J.playSec += dt;
      const g = this.current();
      if (g) g.min += dt / 60;
    }
    this.saveT += dt;
    if (this.saveT > 15) { this.saveT = 0; this.snapshot(state); this.save(); }
  }
  // where play stood the last time it stopped: the most honest answer to "where do people quit?"
  snapshot(state) {
    if (!state) return;
    // Stepping out to the menu (to send a report, say) shouldn't hide where play really stopped.
    if (state.mode === 'menu' && this.J.stop && this.J.stop.mode !== 'menu') return;
    this.J.stop = { ...state, min: Math.round(this.J.playSec / 60) };
  }
  stop(state) {
    if (!this.on) return;
    this.snapshot(state);
    if (this.sessionSec > 5) { this.J.lens.push(Math.round(this.sessionSec)); if (this.J.lens.length > 40) this.J.lens.shift(); }
    this.sessionSec = 0;
    this.save();
  }

  summary() {
    const J = this.J;
    return `${J.sessions} session${J.sessions === 1 ? '' : 's'} · ${(J.playSec / 3600).toFixed(1)}h played · ${J.reports ? `${J.reports} sent` : 'none sent yet'}`;
  }

  // the report: a short human summary, then the same facts as data
  report(state) {
    this.snapshot(state);
    const J = this.J;
    const data = {
      v: 1, game: GAME_VERSION, id: J.id, since: J.since, sent: today(),
      sessions: J.sessions, days: J.days.length, playMin: Math.round(J.playSec / 60), openMin: Math.round(J.openSec / 60),
      medSessionMin: Math.round(median(J.lens) / 6) / 10,
      device: J.device, sound: this.settings.sound !== false,
      firsts: J.firsts, counts: J.counts, stop: J.stop, errors: J.errors,
      games: J.games.slice(-8).map(({ mode, on, min, lvl, words, best, score, end }) => ({ mode, on, min: Math.round(min), lvl, words, best, score, end })),
    };
    const best = J.games.reduce((m, g) => Math.max(m, g.lvl), 1);
    const zapped = J.games.filter((g) => g.end === 'zapped').length;
    const c = J.counts;
    const title = `Field report · ${data.sessions} session${data.sessions === 1 ? '' : 's'} · ${(data.playMin / 60).toFixed(1)}h played · best level ${best}`;
    const body = [
      '_Sent from inside Vowel Play. Anonymous: a random id, dates without times, no names, and no actual words (only their lengths). Read it over, then press Submit._',
      '',
      `- **Played:** ${data.sessions} sessions over ${data.days} day(s), ${data.playMin} min of play (median session ${data.medSessionMin} min)`,
      `- **Games:** ${(c['games:classic'] || 0)} Classic, ${(c['games:action'] || 0)} Action · best level ${best} · zapped ${zapped} time(s)`,
      `- **Words:** ${c.words || 0} made, ${c.invalid || 0} rejected tries`,
      `- **Last stopped at:** ${data.stop ? `${data.stop.mode || 'menu'}, level ${data.stop.lvl || '—'}, ${data.stop.words ?? 0} words into the game` : '—'}`,
      `- **Device:** ${data.device ? data.device.device + (data.device.installed ? ' (installed)' : '') : '—'}`,
      `- **Errors seen:** ${data.errors.n}`,
      '',
      '```json',
      JSON.stringify(data),
      '```',
    ].join('\n');
    return { title, body, data };
  }
}

export function reportRepo() {
  const h = location.hostname, seg = location.pathname.split('/').filter(Boolean)[0];
  return h.endsWith('.github.io') && seg ? `${h.split('.')[0]}/${seg}` : 'Tangentabacus/vowel-play';
}
