/* ---------- play data ----------
   Vowel Play sends anonymous play data on its own, so we can see what's working: how far games
   get and how they end, how long people play and whether they come back, word lengths (never the
   words), how words get made, device type and errors. A random id kept on this device stands in
   for the player; no names, accounts, cookies or IP addresses. Players can switch it off in Stats.

   Records (shapes in analytics/schema.js) wait in an outbox in localStorage and are sent in the
   background: every minute while playing, when a game ends, and when the page is hidden or closed.
   A record keeps its key as it grows, so sending one twice just replaces the older copy: nothing
   is lost if a send fails, and nothing is counted twice. */
import { store } from './store.js';

export const GAME_VERSION = 'v1.8';
// Where play data goes (the Cloudflare Worker in worker/). Empty: keep it waiting on the device.
const COLLECTOR = 'https://vowel-play-stats.tangentabacus.workers.dev/e';
// Local copies of the game don't send, so testing doesn't pollute the stats; add
// ?telemetry=<collector url> to the address to send somewhere for a test.
const IS_LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
const TEST_TO = IS_LOCAL ? new URLSearchParams(location.search).get('telemetry') : null;
export const ENDPOINT = TEST_TO || COLLECTOR;
// The collector's address without /e (the leaderboard lives there too). Empty: no leaderboard.
export const COLLECTOR_BASE = ENDPOINT.replace(/\/e$/, '');
const LOCAL = IS_LOCAL && !TEST_TO;

const MAX_OUTBOX = 300;
const BATCH = 25;
const SEND_EVERY = 60;   // seconds, while playing

const rid = (n = 12) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => (b % 36).toString(36)).join('');
const pad = (n) => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const daysBetween = (a, b) => Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 864e5));
const copy = (o) => JSON.parse(JSON.stringify(o));
const bump = (o, k, n = 1) => { o[k] = (o[k] || 0) + n; };
const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0).toString(36); };

function environment() {
  const ua = navigator.userAgent;
  const touch = matchMedia('(pointer: coarse)').matches;
  const short = Math.min(screen.width, screen.height);
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  let ref = '';
  try { const h = document.referrer ? new URL(document.referrer).hostname.toLowerCase() : ''; if (h && h !== location.hostname) ref = h.slice(0, 60); } catch { /* ignore */ }
  return {
    dev: !touch ? 'desktop' : short < 500 ? 'phone' : 'tablet',
    os: ios ? 'ios' : /Android/.test(ua) ? 'android' : /CrOS/.test(ua) ? 'chromeos' : /Windows/.test(ua) ? 'windows' : /Macintosh/.test(ua) ? 'mac' : /Linux/.test(ua) ? 'linux' : 'other',
    br: /Edg(A|iOS)?\//.test(ua) ? 'edge' : /SamsungBrowser/.test(ua) ? 'samsung' : /Firefox|FxiOS/.test(ua) ? 'firefox' : /Chrome|CriOS/.test(ua) ? 'chrome' : /Safari/.test(ua) ? 'safari' : 'other',
    inst: matchMedia('(display-mode: standalone)').matches || navigator.standalone === true,
    vw: Math.round(innerWidth), vh: Math.round(innerHeight),
    lang: ((navigator.language || '').split('-')[0] || '').toLowerCase().replace(/[^a-z]/g, '').slice(0, 3) || undefined,
    ref: ref || undefined,
    motion: matchMedia('(prefers-reduced-motion: reduce)').matches,
  };
}

export class Journal {
  constructor(settings) {
    this.settings = settings;
    // The player: a random id, plus when they first came. Carries over the id from the old journal.
    const old = store.get('journal', null);
    this.P = store.get('player', null) || {
      id: old && /^[a-z0-9]{6,20}$/.test(old.id) ? old.id : rid(),
      first: old && old.since ? old.since : today(), n: 0, last: null,
    };
    if (old) store.del('journal');
    this.out = store.get('outbox', {});   // key → newest copy of a record waiting to be sent
    this.games = store.get('games', {});  // mode → that mode's unfinished game
    this.cur = null;                      // the game being played now
    this.S = null;                        // this session
    this.errs = {};
    this.sendT = 0; this.saveT = 0; this.sending = false;
  }
  get on() { return this.settings.reports !== false; }

  sessionStart({ saved = false } = {}) {
    if (!this.on) return;
    const P = this.P, d = today();
    P.n++;
    const gap = P.last ? daysBetween(P.last, d) : 0;
    P.last = d;
    store.set('player', P);
    this.S = {
      t: 's', k: rid(), pid: P.id, v: GAME_VERSION, d, n: P.n, first: P.first, gap, ...environment(),
      sound: this.settings.sound !== false, saved, open: 0, play: 0, games: 0, words: 0, ui: {}, intro: 'none', introSec: 0, err: 0,
    };
    this.queue(this.S);
    this.persist();
    this.flush();
  }

  newGame(mode, res) {
    return {
      t: 'g', k: rid(), pid: this.P.id, v: GAME_VERSION, d: today(), sid: this.S.k, mode, res, sec: 0, lvl: 1, score: 0, words: 0,
      lens: {}, best: 0, inv: 0, input: {}, gems: {}, used: {}, drops: 0, grounded: 0, scr: 0, bonus: 0, stash: 0, stashDone: 0,
      lv: [], lvw: [], end: 'open', sparks: 0, chain: 0, od: 0, hints: 0,
    };
  }

  track(ev, d = {}) {
    if (!this.on || !this.S) return;
    const S = this.S;
    let G = this.cur;
    switch (ev) {
      case 'start': {
        const old = this.games[d.mode];
        if (old) { old.end = d.why === 'restart' ? 'restart' : 'quit'; this.queue(old); }
        G = this.cur = this.games[d.mode] = this.newGame(d.mode, false);
        S.games++;
        break;
      }
      case 'resume':
        G = this.games[d.mode];
        if (!G) G = this.games[d.mode] = this.newGame(d.mode, true); // a save from before play data existed
        G.res = true; G.sid = S.k; G.end = 'open';
        this.cur = G;
        S.games++;
        break;
      case 'word':
        if (!G) break;
        G.words++; S.words++;
        bump(G.lens, String(Math.min(d.len, 10)));
        bump(G.input, d.input);
        G.best = Math.max(G.best, d.len);
        G.grounded += d.sparks || 0;
        for (const k of d.gems || []) bump(G.used, k);
        G.score = d.score;
        break;
      case 'invalid': if (G) G.inv++; break;
      case 'gem': if (G) bump(G.gems, d.kind); break;
      case 'spark': if (G) G.drops++; break;
      case 'scramble': if (G) G.scr++; break;
      case 'bonus': if (G) G.bonus++; break;
      case 'stash': if (G) G.stash++; break;
      case 'stashDone': if (G) G.stashDone++; break;
      case 'level':
        if (!G) break;
        if (d.level > G.lvl) {
          for (let l = G.lvl + 1; l <= d.level && G.lv.length < 100; l++) { G.lv.push(Math.round(G.sec)); G.lvw.push(G.words); }
          G.lvl = d.level;
        }
        break;
      case 'zapped':
        if (!G) break;
        Object.assign(G, { end: 'zapped', lvl: Math.max(G.lvl, d.level), score: d.score, sparks: d.sparks || 0 });
        this.queue(G);
        delete this.games[G.mode];
        this.cur = null;
        this.queue(S);
        this.persist();
        this.flush();
        return;
      case 'state': if (G) { G.score = d.score; G.sparks = d.sparks; } break;
      case 'chain': if (G) G.chain = Math.max(G.chain || 0, d.chain || 0); break;
      case 'overdrive': if (G) G.od = (G.od || 0) + 1; break;
      case 'hint': if (G) G.hints = (G.hints || 0) + 1; break;
      case 'intro': S.intro = d.how; S.introSec = Math.round(d.sec || 0); break;
      case 'ui': bump(S.ui, d.k); break;
      case 'error': {
        const at = /([a-z]{2,12}\.js):(\d+)/.exec(d.where || '');
        const msg = String(d.msg || '').slice(0, 140);
        const key = hash(S.k + (at ? at[0] : '') + msg);
        const e = this.errs[key] || (this.errs[key] = { t: 'e', k: 'e' + key + rid(4), pid: this.P.id, v: GAME_VERSION, d: today(), sid: S.k, at: at ? at[0] : undefined, msg, n: 0 });
        if (e.n >= 50) return; // a runaway error: counted enough
        e.n++; S.err++;
        this.queue(e);
        break;
      }
    }
    this.queue(S);
    if (G) this.queue(G);
    this.persist();
  }

  // every frame
  tick(dt, playing) {
    if (!this.on || !this.S || document.hidden) return;
    this.S.open += dt;
    if (playing) { this.S.play += dt; if (this.cur) this.cur.sec += dt; }
    this.saveT += dt; this.sendT += dt;
    if (this.saveT >= 10) {
      this.saveT = 0;
      this.queue(this.S);
      if (this.cur) this.queue(this.cur);
      this.persist();
    }
    if (this.sendT >= SEND_EVERY) { this.sendT = 0; this.flush(); }
  }

  // the page is being hidden or closed: send what we have now
  stop() {
    if (!this.on || !this.S) return;
    this.queue(this.S);
    if (this.cur) this.queue(this.cur);
    this.persist();
    this.flush(true);
  }

  queue(rec) {
    if (!this.on) return;
    const r = copy(rec);
    if (r.t === 's') { r.open = Math.round(r.open); r.play = Math.round(r.play); }
    if (r.t === 'g') r.sec = Math.round(r.sec);
    this.out[r.k] = r;
    const keys = Object.keys(this.out);
    if (keys.length > MAX_OUTBOX) for (const k of keys.slice(0, keys.length - MAX_OUTBOX)) delete this.out[k];
  }
  persist() {
    store.set('player', this.P);
    store.set('outbox', this.out);
    store.set('games', this.games);
  }

  // Send what's waiting. A beacon (page closing) can't report back, so its records stay in the
  // outbox and go again next time: a harmless repeat.
  flush(beacon = false) {
    if (!this.on || !ENDPOINT || LOCAL) return;
    const recs = Object.values(this.out).slice(0, BATCH);
    if (!recs.length) return;
    const body = JSON.stringify({ r: recs });
    if (beacon && navigator.sendBeacon) {
      try { if (navigator.sendBeacon(ENDPOINT, new Blob([body], { type: 'text/plain' }))) return; } catch { /* fall back to fetch */ }
    }
    if (this.sending) return;
    this.sending = true;
    const sent = recs.map((r) => [r.k, JSON.stringify(r)]);
    fetch(ENDPOINT, { method: 'POST', body, headers: { 'content-type': 'text/plain' }, keepalive: body.length < 60000, credentials: 'omit' })
      .then((res) => {
        if (!res.ok) return;
        for (const [k, s] of sent) if (this.out[k] && JSON.stringify(this.out[k]) === s) delete this.out[k];
        store.set('outbox', this.out);
        if (Object.keys(this.out).length && !beacon) setTimeout(() => this.flush(), 1000);
      })
      .catch(() => { /* offline: try again later */ })
      .finally(() => { this.sending = false; });
  }

  // Switched off: forget everything waiting and stop sending.
  clear() {
    this.out = {}; this.games = {}; this.cur = null; this.S = null; this.errs = {};
    store.del('outbox'); store.del('games');
  }
}
