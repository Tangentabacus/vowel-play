/* ---------- the weekly leaderboard ----------
   Each player's best score this week (Monday to Monday, UTC), per mode, on the collector (worker/).
   Names come from the player's random id (names.js), so nobody types anything.
   The game never just claims a score: it sends the whole game (seed, starting stashes, every move)
   and it shows on the board at once, marked as being checked. Every few minutes
   tools/verify-runs.mjs replays waiting games with the exact rules and word list of the build they
   were played on; games whose replay doesn't give the same score come off the board for good.
   The board refreshes itself while it's on screen, so it follows play live.
   Sends at most every 20s while the score climbs, and right away when a game ends. */
import { COLLECTOR_BASE } from './journal.js';
import { playerName } from './names.js';

const SEND_EVERY = 20_000;
const REFRESH_EVERY = 30_000;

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
  }
  get on() { return !!COLLECTOR_BASE && this.settings.board !== false; }
  get name() { return playerName(this.pid); }
  thisWeek() { return weekStart().toISOString().slice(0, 10); }

  // A new week (Monday, UTC) starts a fresh board.
  rollWeek() { const w = this.thisWeek(); if (w !== this.week) { this.week = w; this.sent = {}; this.data = {}; } }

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
  }
  send(gid, game) {
    this.lastSend = performance.now();
    this.pending = null;
    this.sent[gid] = game.score;
    const body = JSON.stringify({ pid: this.pid, gid, ...game.run() });
    fetch(COLLECTOR_BASE + '/score', { method: 'POST', body, headers: { 'content-type': 'text/plain' }, credentials: 'omit', keepalive: body.length < 60000 })
      .then((r) => (r.ok ? r.json() : null))
      .then((b) => { if (b) this.take(b); })
      .catch(() => { this.sent[gid] = 0; });
  }
  // The board for a mode, refreshed at most once a minute unless forced.
  async fetch(mode, force = false) {
    if (!this.on) return null;
    this.rollWeek();
    if (!force && this.data[mode] && performance.now() - (this.lastFetch[mode] || 0) < REFRESH_EVERY) return this.data[mode];
    this.lastFetch[mode] = performance.now();
    try {
      const r = await fetch(`${COLLECTOR_BASE}/board?mode=${mode}&pid=${this.pid}`, { credentials: 'omit' });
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
