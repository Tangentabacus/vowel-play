/* ---------- the weekly leaderboard ----------
   Each player's best score this week (Monday to Monday, UTC), per mode, on the collector (worker/).
   Names come from the player's random id (names.js), so nobody types anything.
   The game never just claims a score: it sends the whole game (seed, starting stashes, every move)
   and it shows on the board at once, marked as being checked. Every few minutes
   tools/verify-runs.mjs replays waiting games with the exact rules and word list of the build they
   were played on; games whose replay doesn't give the same score come off the board for good.
   You see your own game on the board straight away (marked as being checked); other players see
   it once it passes. The board refreshes itself while it's on screen, so it follows play live.
   Sends at most every 20s while the score climbs, and right away when a game ends.

   Nothing is lost to a bad connection: the newest copy of each game waits in an outbox on this
   device until the collector has it, and goes again later (also after a reload, or when the
   device comes back online). If the collector says to slow down, it waits as long as asked.
   The full contract is docs/backend.md. */
import { COLLECTOR_BASE } from './journal.js';
import { playerName } from './names.js';
import { store } from './store.js';

const SEND_EVERY = 20_000;
const REFRESH_EVERY = 30_000;
const RETRY_MIN = 20_000, RETRY_MAX = 10 * 60_000;
const OUTBOX_MAX = 6;

export class Leaderboard {
  constructor(settings, pid) {
    this.settings = settings;
    this.pid = pid;
    this.sent = {};      // game -> best score sent this week
    this.week = '';
    this.lastSend = 0;
    this.lastFetch = {};
    this.data = {};      // mode -> last board from the server
    this.onChange = () => {};
    this.outbox = store.get('scoreOutbox', {});   // gid -> { week, score, body } not yet received
    this.waitUntil = 0;  // don't send before this (backing off)
    this.retry = RETRY_MIN;
    this.sending = false;
    this.dropOld();
    addEventListener('online', () => { this.waitUntil = 0; this.flush(); });
    addEventListener('pagehide', () => this.beacon());
    setTimeout(() => this.flush(), 3000);   // anything left over from last time
  }
  get on() { return !!COLLECTOR_BASE && this.settings.board !== false; }
  get name() { return playerName(this.pid); }
  thisWeek() { return weekStart().toISOString().slice(0, 10); }

  // A new week (Monday, UTC) starts a fresh board.
  rollWeek() { const w = this.thisWeek(); if (w !== this.week) { this.week = w; this.sent = {}; this.data = {}; this.dropOld(); } }

  // Games from a past week no longer count anywhere.
  dropOld() {
    const w = this.thisWeek();
    for (const [gid, e] of Object.entries(this.outbox)) if (e.week !== w) delete this.outbox[gid];
    this.saveOutbox();
  }
  saveOutbox() {
    const keys = Object.keys(this.outbox);
    if (keys.length > OUTBOX_MAX) {
      keys.sort((a, b) => this.outbox[a].at - this.outbox[b].at);
      for (const k of keys.slice(0, keys.length - OUTBOX_MAX)) delete this.outbox[k];
    }
    store.set('scoreOutbox', this.outbox);
  }
  // Forget everything waiting (leaderboard switched off, or progress reset).
  clear() { this.outbox = {}; this.pending = null; store.del('scoreOutbox'); }

  // Called whenever the score changes: sends the game if its score went up since the last send.
  score(game, now = false) {
    if (!this.on || !(game.score > 0) || !game.version) return;
    this.rollWeek();
    const gid = `${this.pid}-${(game.seed >>> 0).toString(36)}`;
    if (game.score <= (this.sent[gid] || 0)) return;
    if (!now && performance.now() - this.lastSend < SEND_EVERY) { this.pending = game; return; }
    this.send(gid, game);
  }
  tick() {
    if (this.pending && performance.now() - this.lastSend >= SEND_EVERY) { const g = this.pending; this.pending = null; this.score(g); }
    if (!this.sending && Object.keys(this.outbox).length && Date.now() >= this.waitUntil) this.flush();
  }
  // Queue the game's newest copy and send it.
  send(gid, game) {
    this.lastSend = performance.now();
    this.pending = null;
    this.sent[gid] = game.score;
    this.outbox[gid] = { week: this.week, score: game.score, at: Date.now(), body: JSON.stringify({ pid: this.pid, gid, ...game.run() }) };
    this.saveOutbox();
    this.flush();
  }
  // Send what's waiting, one game at a time, highest score first.
  async flush() {
    if (!this.on || this.sending || Date.now() < this.waitUntil || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
    const next = Object.entries(this.outbox).sort((a, b) => b[1].score - a[1].score)[0];
    if (!next) return;
    const [gid, e] = next;
    this.sending = true;
    try {
      const r = await fetch(COLLECTOR_BASE + '/score', { method: 'POST', body: e.body, headers: { 'content-type': 'text/plain' }, credentials: 'omit', keepalive: e.body.length < 60000 });
      if (r.ok || (r.status >= 400 && r.status < 500 && r.status !== 429 && r.status !== 408)) {
        // received (or refused for good, which retrying can't fix): done with this copy
        if (this.outbox[gid] === e) delete this.outbox[gid];
        this.saveOutbox();
        this.retry = RETRY_MIN;
        if (r.ok) this.take(await r.json().catch(() => null));
      } else this.backOff(+r.headers.get('retry-after'));
    } catch { this.backOff(); }
    this.sending = false;
    if (Object.keys(this.outbox).length && Date.now() >= this.waitUntil) setTimeout(() => this.flush(), 1000);
  }
  backOff(secs) {
    const wait = secs > 0 ? Math.min(secs * 1000, RETRY_MAX) : this.retry;
    this.waitUntil = Date.now() + wait;
    this.retry = Math.min(RETRY_MAX, this.retry * 2);
  }
  // The page is closing: one last try for the best game waiting (can't hear back, so it stays
  // queued and goes again next time; the collector ignores repeats).
  beacon() {
    if (!this.on || !navigator.sendBeacon) return;
    const next = Object.values(this.outbox).sort((a, b) => b.score - a.score)[0];
    if (next && next.body.length < 60000) try { navigator.sendBeacon(COLLECTOR_BASE + '/score', new Blob([next.body], { type: 'text/plain' })); } catch { /* ignore */ }
  }
  // The board for a mode, refreshed at most once a minute unless forced.
  async fetch(mode, force = false) {
    if (!this.on) return null;
    this.rollWeek();
    if (!force && this.data[mode] && performance.now() - (this.lastFetch[mode] || 0) < REFRESH_EVERY) return this.data[mode];
    this.lastFetch[mode] = performance.now();
    try {
      const r = await fetch(`${COLLECTOR_BASE}/board?mode=${mode}&pid=${this.pid}`, { credentials: 'omit', cache: 'no-store' });
      if (!r.ok) return this.data[mode] || null;
      return this.take(await r.json());
    } catch { return this.data[mode] || null; }
  }
  take(b) {
    if (!b || !b.mode) return null;
    this.data[b.mode] = b;
    this.lastFetch[b.mode] = performance.now();
    this.onChange(b);
    return b;
  }
}

// The current week's Monday, 00:00 UTC.
export function weekStart(now = new Date()) {
  const back = (now.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - back));
}
// Time until the board resets (next Monday, 00:00 UTC), and that moment in the player's own time.
export function untilReset() {
  const next = new Date(weekStart().getTime() + 7 * 864e5);
  const m = Math.max(0, Math.round((next - new Date()) / 60000));
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60;
  const left = d ? `${d}d ${h}h` : h ? `${h}h ${mm}m` : `${mm}m`;
  const local = next.toLocaleString(undefined, { weekday: 'long', hour: 'numeric', minute: '2-digit' });
  return { left, local };
}
