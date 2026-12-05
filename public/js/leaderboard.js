/* ---------- the daily leaderboard ----------
   Each player's best score today (UTC), per mode, on the collector (worker/). Names come from the
   player's random id (names.js), so nobody types anything. The game sends a score when it beats
   what it last sent (at most every 15s while playing, and right away when a game ends) and shows
   the player's place in the top bar. Off when there's no collector or the player opts out. */
import { COLLECTOR_BASE } from './journal.js';
import { playerName } from './names.js';

const SEND_EVERY = 15_000;
const REFRESH_EVERY = 60_000;

export class Leaderboard {
  constructor(settings, pid) {
    this.settings = settings;
    this.pid = pid;
    this.sent = {};      // mode -> best score sent today
    this.day = '';
    this.lastSend = 0;
    this.lastFetch = {};
    this.data = {};      // mode -> last board from the server
    this.onChange = () => {};
  }
  get on() { return !!COLLECTOR_BASE && this.settings.board !== false; }
  get name() { return playerName(this.pid); }
  today() { return new Date().toISOString().slice(0, 10); }

  // A new day (UTC) starts a fresh board.
  rollDay() { const d = this.today(); if (d !== this.day) { this.day = d; this.sent = {}; this.data = {}; } }

  // Called whenever the score changes; sends only if it beats what's been sent today.
  score(mode, score, level, now = false) {
    if (!this.on || !(score > 0)) return;
    this.rollDay();
    if (score <= (this.sent[mode] || 0)) return;
    if (!now && performance.now() - this.lastSend < SEND_EVERY) { this.pending = { mode, score, level }; return; }
    this.send(mode, score, level);
  }
  tick() {
    if (this.pending && performance.now() - this.lastSend >= SEND_EVERY) { const p = this.pending; this.pending = null; this.score(p.mode, p.score, p.level); }
  }
  send(mode, score, level) {
    this.lastSend = performance.now();
    this.pending = null;
    this.sent[mode] = score;
    fetch(COLLECTOR_BASE + '/score', { method: 'POST', body: JSON.stringify({ pid: this.pid, mode, score, level }), headers: { 'content-type': 'text/plain' }, credentials: 'omit', keepalive: true })
      .then((r) => (r.ok ? r.json() : null))
      .then((b) => { if (b) this.take(b); })
      .catch(() => { this.sent[mode] = 0; });
  }
  // The board for a mode, refreshed at most once a minute unless forced.
  async fetch(mode, force = false) {
    if (!this.on) return null;
    this.rollDay();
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

// Time until the board resets (midnight UTC), for the panel.
export function untilReset() {
  const now = new Date();
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  const m = Math.max(0, Math.round((next - now) / 60000));
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
}
