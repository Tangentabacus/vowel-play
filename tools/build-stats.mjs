#!/usr/bin/env node
/* Builds the public stats page from the play-data log.
     node tools/build-stats.mjs [logDir=analytics/log] [outDir=public/stats]
   Reads every analytics/log/YYYY/MM-DD.jsonl, keeps the newest copy of each record, and writes
   public/stats/index.html (the page) and data.json (the same numbers). Records are re-checked
   against analytics/schema.js, every string is HTML-escaped, and free text (error messages,
   referrers seen only once) never reaches the page. */
import { readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanStored, LEN, GEM, INPUT, UI } from '../analytics/schema.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const logDir = process.argv[2] || join(root, 'analytics/log');
const outDir = process.argv[3] || join(root, 'public/stats');

/* ---------- load ---------- */
function* files(dir) {
  if (!existsSync(dir)) return;
  for (const f of readdirSync(dir).sort()) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) yield* files(p);
    else if (f.endsWith('.jsonl')) yield p;
  }
}
const byKey = new Map();
for (const f of files(logDir)) {
  for (const line of readFileSync(f, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    let raw; try { raw = JSON.parse(line); } catch { continue; }
    const r = cleanStored(raw);
    if (!r) continue;
    const prev = byKey.get(r.k);
    if (!prev || r.ts >= prev.ts) byKey.set(r.k, r);
  }
}
const all = [...byKey.values()];
const sessions = all.filter((r) => r.t === 's');
const games = all.filter((r) => r.t === 'g');
const errors = all.filter((r) => r.t === 'e');

/* ---------- helpers ---------- */
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const median = (a) => { const b = a.filter(Number.isFinite).sort((x, y) => x - y); if (!b.length) return null; const m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
const sum = (a) => a.reduce((s, x) => s + (x || 0), 0);
const r1 = (x) => (x == null ? null : Math.round(x * 10) / 10);
const pct = (n, d) => (d ? Math.round((n / d) * 1000) / 10 : null);
const tally = (o, k, n = 1) => { if (k != null) o[k] = (o[k] || 0) + n; };
const addDays = (day, n) => new Date(Date.parse(day) + n * 864e5).toISOString().slice(0, 10);
const daySpan = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const latest = (rows, key) => { const m = new Map(); for (const r of rows) { const p = m.get(r[key]); if (!p || r.ts > p.ts) m.set(r[key], r); } return [...m.values()]; };
const mergeCounts = (rows, f) => { const o = {}; for (const r of rows) for (const [k, v] of Object.entries(r[f] || {})) tally(o, k, v); return o; };

/* ---------- aggregate ---------- */
const today = all.reduce((m, r) => (r.day && r.day > m ? r.day : m), '') || new Date().toISOString().slice(0, 10);

// players: every id seen, with the days they played
const P = new Map();
const player = (pid) => { if (!P.has(pid)) P.set(pid, { days: new Set(), sessions: 0, play: 0, games: [], first: null }); return P.get(pid); };
for (const s of sessions) {
  const p = player(s.pid);
  p.sessions++; p.play += s.play || 0;
  if (s.d) { p.days.add(s.d); if (!p.first || s.d < p.first) p.first = s.d; }
}
for (const g of games) player(g.pid).games.push(g);
for (const p of P.values()) if (!p.first) p.first = today;
const players = [...P.values()];

// players per day, last 30 days
const daily = [];
for (let i = 29; i >= 0; i--) {
  const day = addDays(today, -i);
  daily.push({ day, active: players.filter((p) => p.days.has(day)).length, fresh: players.filter((p) => p.first === day).length });
}
const activeIn = (n) => players.filter((p) => [...p.days].some((d) => daySpan(d, today) < n)).length;

// returning
const returned = (minAge, after) => {
  const pool = players.filter((p) => daySpan(p.first, today) >= minAge);
  return { pool: pool.length, n: pool.filter((p) => [...p.days].some((d) => daySpan(p.first, d) >= after)).length };
};
const ret1 = returned(1, 1), ret7 = returned(7, 7), ret30 = returned(30, 30);

// the path from opening the game to getting hooked: share of players who got this far
const reached = (f) => players.filter(f).length;
const maxLvl = (p) => p.games.reduce((m, g) => Math.max(m, g.lvl || 1), 0);
const funnel = [
  ['opened the game', players.length],
  ['started a game', reached((p) => p.games.length > 0)],
  ['made a word', reached((p) => p.games.some((g) => g.words > 0))],
  ['made 10 words in a game', reached((p) => p.games.some((g) => g.words >= 10))],
  ['reached level 2', reached((p) => maxLvl(p) >= 2)],
  ['reached level 5', reached((p) => maxLvl(p) >= 5)],
  ['reached level 10', reached((p) => maxLvl(p) >= 10)],
  ['played 2+ games', reached((p) => p.games.length >= 2)],
  ['came back another day', reached((p) => p.days.size >= 2)],
  ['played on 5+ days', reached((p) => p.days.size >= 5)],
];

// games
const finished = games.filter((g) => g.end !== 'open' || daySpan(g.day || today, today) >= 7); // open + untouched for a week = left for good
const mins = (g) => (g.sec || 0) / 60;
const modeRow = (mode) => {
  const gs = games.filter((g) => g.mode === mode), fin = finished.filter((g) => g.mode === mode);
  return {
    mode, games: gs.length, players: new Set(gs.map((g) => g.pid)).size,
    medLevel: median(fin.map((g) => g.lvl)), medMin: r1(median(fin.map(mins))), medWords: median(fin.map((g) => g.words)),
    zapped: pct(fin.filter((g) => g.end === 'zapped').length, fin.length),
  };
};
const modes = [modeRow('classic'), modeRow('action')];
const levelBucket = (l) => (l <= 15 ? String(l) : l <= 20 ? '16–20' : l <= 30 ? '21–30' : '31+');
const levelOrder = (k) => parseInt(k, 10);
const levelReached = {}, zapLevel = {}, ends = {};
for (const g of finished) tally(levelReached, levelBucket(g.lvl || 1));
for (const g of games.filter((x) => x.end === 'zapped')) tally(zapLevel, levelBucket(g.lvl || 1));
const END_LABEL = { zapped: 'zapped by a spark', quit: 'left for a new game', restart: 'restarted', open: 'still going or left mid-game' };
for (const g of games) tally(ends, END_LABEL[g.end] || g.end);

// pace: play time and words to reach each level (lv[0] is level 2)
const pace = [2, 3, 4, 5, 6, 8, 10, 12, 15, 20].map((L) => {
  const gs = games.filter((g) => (g.lv || []).length >= L - 1);
  return { level: L, games: gs.length, min: r1(median(gs.map((g) => g.lv[L - 2] / 60))), words: median(gs.map((g) => (g.lvw || [])[L - 2])) };
}).filter((x) => x.games);

// words
const lens = mergeCounts(games, 'lens');
const totalWords = sum(Object.values(lens));
const letters = sum(Object.entries(lens).map(([k, v]) => +k * v));
const inputs = mergeCounts(games, 'input');
const inputTotal = sum(Object.values(inputs));
const invalid = sum(games.map((g) => g.inv));
const wpm = median(games.filter((g) => g.sec >= 60 && g.words >= 3).map((g) => g.words / mins(g)));

// sparks, gems, the rest
const drops = sum(games.map((g) => g.drops)), grounded = sum(games.map((g) => g.grounded));
const gemsMade = mergeCounts(games, 'gems'), gemsUsed = mergeCounts(games, 'used');
const played = games.filter((g) => g.words > 0);
const perGame = (f) => r1(median(played.map(f)));

// the intro
const introSessions = sessions.filter((s) => s.intro && s.intro !== 'none');
const intro = {
  shown: introSessions.length,
  watched: introSessions.filter((s) => s.intro === 'watched').length,
  skipped: introSessions.filter((s) => s.intro === 'skipped').length,
  skipSec: median(introSessions.filter((s) => s.intro === 'skipped').map((s) => s.introSec)),
};
// who went on to play after the intro, by how it went
const afterIntro = (how) => {
  const pids = new Set(introSessions.filter((s) => s.intro === how).map((s) => s.pid));
  return { n: pids.size, word: [...pids].filter((pid) => P.get(pid).games.some((g) => g.words > 0)).length, back: [...pids].filter((pid) => P.get(pid).days.size >= 2).length };
};
const introWatched = afterIntro('watched'), introSkipped = afterIntro('skipped');

// buttons: share of sessions that pressed each at least once
const uiUse = {};
for (const k of UI) uiUse[k] = pct(sessions.filter((s) => (s.ui || {})[k]).length, sessions.length) || 0;

// audience: each player once, as of their latest session
const lastSession = latest(sessions, 'pid');
const share = (f) => { const o = {}; for (const s of lastSession) tally(o, f(s)); return o; };
const widthBucket = (w) => (!w ? null : w < 400 ? 'under 400px' : w < 768 ? '400–767px' : w < 1200 ? '768–1199px' : '1200px+');
const refs = {}, refPlayers = {};
for (const s of lastSession) if (s.ref) tally(refPlayers, s.ref);
for (const [k, v] of Object.entries(refPlayers)) if (v >= 2) refs[k] = v; // a referrer seen once stays off the page
const audience = {
  device: share((s) => s.dev), os: share((s) => s.os), browser: share((s) => s.br), country: share((s) => s.cc || '??'),
  language: share((s) => s.lang || '??'), width: share((s) => widthBucket(s.vw)), referrer: refs,
  installed: pct(lastSession.filter((s) => s.inst).length, lastSession.length),
  soundOff: pct(lastSession.filter((s) => s.sound === false).length, lastSession.length),
  reducedMotion: pct(lastSession.filter((s) => s.motion).length, lastSession.length),
};

// health: by where in the code, never by message
const errAt = {};
const errPlayers = {};
for (const e of errors) { const at = e.at || 'unknown place'; tally(errAt, at, e.n || 1); (errPlayers[at] = errPlayers[at] || new Set()).add(e.pid); }
const health = {
  sessionsWithErrors: pct(sessions.filter((s) => s.err > 0).length, sessions.length),
  top: Object.entries(errAt).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([at, n]) => ({ at, n, players: errPlayers[at].size })),
};

// versions: is a change helping?
const versions = [...new Set(games.map((g) => g.v).concat(sessions.map((s) => s.v)))].sort((a, b) => b.localeCompare(a, 'en', { numeric: true })).map((v) => {
  const fin = finished.filter((g) => g.v === v), gs = games.filter((g) => g.v === v);
  const wl = mergeCounts(gs, 'lens'), wn = sum(Object.values(wl));
  return {
    v, players: new Set(sessions.filter((s) => s.v === v).map((s) => s.pid)).size, games: gs.length,
    medLevel: median(fin.map((g) => g.lvl)), medMin: r1(median(fin.map(mins))), zapped: pct(fin.filter((g) => g.end === 'zapped').length, fin.length),
    avgLen: wn ? r1(sum(Object.entries(wl).map(([k, n]) => +k * n)) / wn) : null,
  };
});

const S = {
  through: today,
  players: players.length, newThisWeek: players.filter((p) => daySpan(p.first, today) < 7).length,
  active: { day: activeIn(1), week: activeIn(7), month: activeIn(30) },
  sessions: sessions.length, hours: r1(sum(sessions.map((s) => s.play)) / 3600),
  medSessionMin: r1(median(sessions.map((s) => (s.open || 0) / 60))), medPlayMinPerPlayer: r1(median(players.map((p) => p.play / 60))),
  medSessionsPerPlayer: median(players.map((p) => p.sessions)),
  returned: { day: ret1, week: ret7, month: ret30 },
  daily, funnel, modes, levelReached, zapLevel, ends, pace,
  words: { total: totalWords, avgLen: totalWords ? Math.round((letters / totalWords) * 100) / 100 : null, invalidPer100: pct(invalid, totalWords), wpm: r1(wpm), lens, inputs },
  sparks: { drops, grounded, groundedShare: pct(grounded, drops), perGame: perGame((g) => g.drops), groundedPerGame: perGame((g) => g.grounded) },
  gems: { made: gemsMade, used: gemsUsed },
  extras: { scramblesPerGame: perGame((g) => g.scr), bonusGames: pct(played.filter((g) => g.bonus > 0).length, played.length), stashPerGame: perGame((g) => g.stash) },
  combo: {
    gamesWithOverdrive: pct(played.filter((g) => g.od > 0).length, played.length), overdrivesPerGame: perGame((g) => g.od || 0),
    medBestChain: perGame((g) => g.chain || 0),
    hintedGames: pct(played.filter((g) => g.hints > 0).length, played.length),
  },
  intro: { ...intro, watchedThenWord: pct(introWatched.word, introWatched.n), skippedThenWord: pct(introSkipped.word, introSkipped.n), watchedBack: pct(introWatched.back, introWatched.n), skippedBack: pct(introSkipped.back, introSkipped.n) },
  ui: uiUse, audience, health, versions,
};

/* ---------- page ---------- */
const fmt = (x, suffix = '') => (x == null ? '—' : (typeof x === 'number' ? x.toLocaleString('en-US') : x) + suffix);
const tile = (n, label) => `<div class="tile"><div class="n">${esc(n)}</div><div class="l">${esc(label)}</div></div>`;
function bars(o, { order, label, top = 20, unit = '', of } = {}) {
  let rows = Object.entries(o).filter(([, v]) => v > 0);
  rows.sort(order ? (a, b) => order(a[0]) - order(b[0]) : (a, b) => b[1] - a[1]);
  rows = rows.slice(0, top);
  if (!rows.length) return '<p class="none">Nothing yet.</p>';
  const max = Math.max(...rows.map((r) => r[1]));
  return '<div class="bars">' + rows.map(([k, v]) => {
    const shown = of ? `${pct(v, of)}%` : `${Math.round(v * 10) / 10}${unit}`;
    return `<div class="bar"><span class="k">${esc(label ? label(k) : k)}</span><span class="track"><span class="fill" style="width:${((v / max) * 100).toFixed(1)}%"></span></span><span class="v">${esc(shown)}</span></div>`;
  }).join('') + '</div>';
}
function table(head, rows) {
  if (!rows.length) return '<p class="none">Nothing yet.</p>';
  return `<table><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}
function dailyChart(rows) {
  const W = 600, H = 140, pad = 18, bw = (W - pad) / rows.length;
  const max = Math.max(1, ...rows.map((r) => r.active));
  const bars = rows.map((r, i) => {
    const x = pad + i * bw, h = ((H - 24) * r.active) / max, hn = ((H - 24) * r.fresh) / max;
    return `<g><title>${esc(r.day)}: ${r.active} players, ${r.fresh} new</title><rect x="${x + 1}" y="${H - 14 - h}" width="${bw - 2}" height="${h}" rx="2" fill="#8d6bff"/><rect x="${x + 1}" y="${H - 14 - hn}" width="${bw - 2}" height="${hn}" rx="2" fill="#2fd6a6"/></g>`;
  }).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Players per day, last 30 days">
<text x="0" y="12" fill="#9d94b8" font-size="11">${max}</text><text x="0" y="${H - 14}" fill="#9d94b8" font-size="11">0</text>
${bars}<text x="${pad}" y="${H - 1}" fill="#9d94b8" font-size="11">${esc(rows[0].day.slice(5))}</text><text x="${W}" y="${H - 1}" fill="#9d94b8" font-size="11" text-anchor="end">${esc(rows[rows.length - 1].day.slice(5))}</text></svg>
<p class="note"><span class="key" style="background:#8d6bff"></span>players that day <span class="key" style="background:#2fd6a6"></span>of them, new</p>`;
}
const retLine = (r, what) => (r.pool ? `${pct(r.n, r.pool)}% ${what} <span class="dim">(of ${r.pool})</span>` : `— ${what}`);
const LEN_LABEL = (k) => (k === '10' ? '10+ letters' : `${k} letters`);
const GEM_LABEL = { mint: 'Mint ●', amber: 'Amber ▲', cobalt: 'Cobalt ◆', prism: 'Prism ★' };
const UI_LABEL = { stats: 'opened Stats', stashes: 'opened Stashes', stash: 'looked in a stash', howto: 'opened How to play', pause: 'paused', sound: 'toggled sound', 'replay-intro': 'replayed the intro', restart: 'restarted a game', menu: 'quit to the menu', 'reset-stats': 'reset their stats', 'reset-all': 'reset all progress', 'telemetry-toggle': 'switched play data off/on' };
const INPUT_LABEL = { tap: 'tapping tiles', drag: 'dragging across', type: 'typing' };
const OS_LABEL = { ios: 'iOS', android: 'Android', windows: 'Windows', mac: 'macOS', linux: 'Linux', chromeos: 'ChromeOS', other: 'other' };

const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Vowel Play · how it's being played</title>
<link rel="icon" href="../icon.svg" type="image/svg+xml">
<style>
  :root{--bg:#120f1c; --panel:#1b1629; --line:#2e2742; --text:#efeafb; --dim:#9d94b8; --accent:#8d6bff; --good:#2fd6a6; --volt:#ffe45c;}
  *{box-sizing:border-box} body{margin:0; background:radial-gradient(60% 40% at 80% 0%, #2a1f4a, transparent 70%), var(--bg); color:var(--text); font:14px/1.5 "Segoe UI", system-ui, -apple-system, sans-serif; min-height:100vh;}
  main{max-width:1040px; margin:0 auto; padding:28px 18px 60px;}
  h1{margin:0 0 4px; font-size:28px; letter-spacing:.01em;} h1 span{color:var(--volt);}
  h2{font-size:13px; text-transform:uppercase; letter-spacing:.1em; color:var(--dim); margin:26px 0 10px; border-bottom:1px solid var(--line); padding-bottom:6px;}
  .sub{color:var(--dim); margin:0 0 18px;} a{color:#b9a8ff;} .dim{color:var(--dim);}
  .tiles{display:grid; grid-template-columns:repeat(auto-fit, minmax(150px, 1fr)); gap:10px;}
  .tile{background:var(--panel); border:1px solid var(--line); border-radius:14px; padding:12px 14px;}
  .tile .n{font-size:26px; font-weight:800; font-variant-numeric:tabular-nums;} .tile .l{color:var(--dim); font-size:12px;}
  .cols{display:grid; grid-template-columns:repeat(auto-fit, minmax(320px, 1fr)); gap:4px 26px;}
  .bars{display:flex; flex-direction:column; gap:5px;}
  .bar{display:grid; grid-template-columns:170px 1fr 60px; gap:8px; align-items:center; font-size:13px;}
  .bar .k{overflow:hidden; text-overflow:ellipsis; white-space:nowrap;}
  .bar .track{background:#241d36; border-radius:99px; height:12px; overflow:hidden;}
  .bar .fill{display:block; height:100%; border-radius:99px; background:linear-gradient(90deg, var(--accent), var(--good));}
  .bar .v{color:var(--dim); text-align:right; font-variant-numeric:tabular-nums;}
  .none, .note{color:var(--dim); font-style:italic; margin:4px 0 8px;}
  .facts{margin:0; padding-left:18px;} .facts li{margin:3px 0;}
  table{width:100%; border-collapse:collapse; font-size:13px; font-variant-numeric:tabular-nums;}
  th{color:var(--dim); font-weight:600; text-align:left; padding:4px 6px; border-bottom:1px solid var(--line);} td{padding:4px 6px; border-bottom:1px solid #231d33;}
  .chart{width:100%; height:auto; display:block;} .key{display:inline-block; width:10px; height:10px; border-radius:3px; margin:0 4px 0 10px; vertical-align:-1px;}
  .wide{grid-column:1/-1;}
</style></head><body><main>
<h1>How Vowel Play is <span>being played</span></h1>
<p class="sub">Anonymous play data sent by <a href="../">the game</a> on its own: a random id per device, no names, accounts or IP addresses, and never the words people make (only their lengths). Players can switch it off in Stats. Data through ${esc(S.through)}.</p>
<div class="tiles">
${tile(fmt(S.players), 'players, all time')}${tile(fmt(S.newThisWeek), 'new in the last 7 days')}${tile(fmt(S.active.day), 'played on the latest day')}
${tile(fmt(S.active.week), 'played in the last 7 days')}${tile(fmt(S.active.month), 'played in the last 30 days')}${tile(fmt(S.hours), 'hours played')}
${tile(fmt(S.sessions), 'visits')}${tile(fmt(S.medSessionMin), 'median visit, minutes')}${tile(fmt(S.medSessionsPerPlayer), 'median visits per player')}
${tile(fmt(games.length), 'games')}${tile(fmt(S.words.total), 'words made')}${tile(fmt(S.medPlayMinPerPlayer), 'median minutes played per player')}
</div>
<div class="cols">
  <section class="wide"><h2>Players per day</h2>${dailyChart(S.daily)}</section>
  <section><h2>From first visit to hooked</h2><p class="note">Share of all players who got this far.</p>${bars(Object.fromEntries(S.funnel), { order: (k) => S.funnel.findIndex((f) => f[0] === k), of: S.players })}</section>
  <section><h2>Coming back</h2><ul class="facts">
    <li>${retLine(S.returned.day, 'came back on a later day')}</li>
    <li>${retLine(S.returned.week, 'played again a week or more after their first visit')}</li>
    <li>${retLine(S.returned.month, 'played again a month or more after their first visit')}</li></ul>
    <p class="note">Each counts only players whose first visit was long enough ago. A player who clears their browser data, or plays on a second device, counts as new.</p></section>
  <section class="wide"><h2>Modes</h2>${table(['mode', 'games', 'players', 'median level', 'median minutes', 'median words', 'ended by a zap'], S.modes.map((m) => [m.mode === 'classic' ? 'Classic' : 'Action', fmt(m.games), fmt(m.players), fmt(m.medLevel), fmt(m.medMin), fmt(m.medWords), fmt(m.zapped, '%')]))}<p class="note">Levels, minutes and words are for finished games.</p></section>
  <section><h2>Level games reach</h2><p class="note">Finished games, by the level they got to.</p>${bars(S.levelReached, { order: levelOrder, label: (k) => 'Level ' + k, top: 30 })}</section>
  <section><h2>Where sparks win</h2><p class="note">The level each zap happened on.</p>${bars(S.zapLevel, { order: levelOrder, label: (k) => 'Level ' + k, top: 30 })}</section>
  <section><h2>How games end</h2>${bars(S.ends, { of: games.length })}</section>
  <section><h2>Pace</h2>${table(['level', 'games that got there', 'median minutes', 'median words'], S.pace.map((p) => [p.level, fmt(p.games), fmt(p.min), fmt(p.words)]))}</section>
  <section><h2>Word lengths</h2><p class="note">Average ${fmt(S.words.avgLen)} letters · ${fmt(S.words.invalidPer100)} rejected tries per 100 words · median ${fmt(S.words.wpm)} words a minute.</p>${bars(S.words.lens, { order: (k) => +k, label: LEN_LABEL, of: S.words.total })}</section>
  <section><h2>How words get made</h2>${bars(S.words.inputs, { label: (k) => INPUT_LABEL[k] || k, of: inputTotal })}</section>
  <section><h2>Sparks</h2><ul class="facts">
    <li>${fmt(S.sparks.drops)} appeared, ${fmt(S.sparks.grounded)} grounded in a word (${fmt(S.sparks.groundedShare, '%')})</li>
    <li>Median per game: ${fmt(S.sparks.perGame)} appeared, ${fmt(S.sparks.groundedPerGame)} grounded</li>
    <li>Median reshuffles per game: ${fmt(S.extras.scramblesPerGame)}</li></ul></section>
  <section><h2>Combo battery and hints</h2><ul class="facts">
    <li>${fmt(S.combo.gamesWithOverdrive, '%')} of games hit OVERDRIVE (median ${fmt(S.combo.overdrivesPerGame)} per game)</li>
    <li>Median longest chain of quick words: ${fmt(S.combo.medBestChain)}</li>
    <li>${fmt(S.combo.hintedGames, '%')} of games got a hint from Sprocket</li></ul></section>
  <section><h2>Gems and extras</h2>${bars(S.gems.made, { label: (k) => (GEM_LABEL[k] || k) + ' made' })}${bars(S.gems.used, { label: (k) => (GEM_LABEL[k] || k) + ' spent' })}
    <p class="note">${fmt(S.extras.bonusGames, '%')} of games found a Bonus Word · median ${fmt(S.extras.stashPerGame)} stashes unlocked per game.</p></section>
  <section><h2>The first-play intro</h2><ul class="facts">
    <li>Shown ${fmt(S.intro.shown)} times: ${fmt(S.intro.watched)} watched, ${fmt(S.intro.skipped)} skipped${S.intro.skipSec != null ? ` (after a median ${fmt(S.intro.skipSec)}s)` : ''}</li>
    <li>Went on to make a word: ${fmt(S.intro.watchedThenWord, '%')} of watchers, ${fmt(S.intro.skippedThenWord, '%')} of skippers</li>
    <li>Came back another day: ${fmt(S.intro.watchedBack, '%')} of watchers, ${fmt(S.intro.skippedBack, '%')} of skippers</li></ul></section>
  <section><h2>Buttons</h2><p class="note">Share of visits that used each.</p>${bars(S.ui, { label: (k) => UI_LABEL[k] || k, unit: '%' })}</section>
  <section><h2>Devices</h2>${bars(S.audience.device)}${bars(S.audience.os, { label: (k) => OS_LABEL[k] || k })}
    <p class="note">${fmt(S.audience.installed, '%')} play from the home screen · ${fmt(S.audience.soundOff, '%')} with sound off · ${fmt(S.audience.reducedMotion, '%')} prefer reduced motion.</p></section>
  <section><h2>Browsers and screens</h2>${bars(S.audience.browser)}${bars(S.audience.width, { label: (k) => 'window ' + k })}</section>
  <section><h2>Where players are</h2>${bars(S.audience.country, { top: 15 })}<p class="note">Languages: ${esc(Object.entries(S.audience.language).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${k} ${v}`).join(' · ') || '—')}</p></section>
  <section><h2>How players found it</h2><p class="note">Sites that linked players here (shown once at least two players came from one).</p>${bars(S.audience.referrer, { top: 12 })}</section>
  <section><h2>Errors</h2><p class="note">${fmt(S.health.sessionsWithErrors, '%')} of visits hit an error. Shown by where in the code they happened.</p>${table(['where', 'times', 'players'], S.health.top.map((e) => [e.at, fmt(e.n), fmt(e.players)]))}</section>
  <section class="wide"><h2>By version</h2><p class="note">To see whether a change helped. Finished games only.</p>${table(['version', 'players', 'games', 'median level', 'median minutes', 'ended by a zap', 'average word'], S.versions.map((v) => [v.v, fmt(v.players), fmt(v.games), fmt(v.medLevel), fmt(v.medMin), fmt(v.zapped, '%'), fmt(v.avgLen)]))}</section>
</div>
<p class="sub" style="margin-top:30px">Built from ${fmt(all.length)} records. The raw log is in the game's repository under analytics/log.</p>
</main></body></html>
`;

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'index.html'), html);
writeFileSync(join(outDir, 'data.json'), JSON.stringify(S, null, 1) + '\n');
console.log(`stats: ${S.players} players, ${S.sessions} visits, ${games.length} games, ${errors.length} error records, through ${S.through}`);
