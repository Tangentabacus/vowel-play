#!/usr/bin/env node
/* Builds the public stats page from field reports.
   Usage: node tools/build-stats.cjs reports.json public/stats
   reports.json: [{ issue, at, data }]: `data` is the JSON a player's game put in a field-report issue.
   Everything in a report is untrusted (anyone can open an issue): numbers are clamped, keys and
   words are reduced to a safe alphabet from known lists, and every string is HTML-escaped. */
'use strict';
const fs = require('fs');
const path = require('path');

const num = (x, max = 1e7) => (Number.isFinite(+x) ? Math.max(0, Math.min(max, +x)) : 0);
const word = (s, n = 40) => String(s == null ? '' : s).replace(/[^a-z0-9_:'. -]/gi, '').slice(0, n);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const median = (a) => { if (!a.length) return 0; const b = [...a].sort((x, y) => x - y); const m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
const tally = (into, k, n = 1) => { if (k) into[k] = (into[k] || 0) + n; };
const obj = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? o : {});
const oneOf = (v, list, dflt = null) => (list.includes(v) ? v : dflt);
const MODES = ['classic', 'action'];
// Only the exact keys the game writes are accepted, so a hand-made report can't add its own text to the page.
const COUNT_KEY = /^(words|letters|invalid|resumes|bonus|stash|stashDone|scramble|sparks|grounded|games:(classic|action)|zapped:(classic|action)|len:([3-9]|10)|input:(tap|drag|type)|gem:(mint|amber|cobalt|prism)|gemUsed:(mint|amber|cobalt|prism)|intro:(watched|skipped))$/;
const FIRST_KEY = /^(game|word|len6|len8|grounded|zapped|bonus|stash|stashDone|scramble|gem:(mint|amber|cobalt|prism)|level([1-9]|1[0-9]|2[0-5]))$/;
const keep = (o, re, max) => Object.fromEntries(Object.entries(obj(o)).filter(([k]) => re.test(k)).map(([k, n]) => [k, num(n, max)]));
// Errors are shown only by where they happened (file:line in one of the game's own files), never by message text.
const errWhere = (s) => { const m = /@(main|game|robot|journal|audio|dict|store|quips)\.js:(\d{1,5})$/.exec(String(s || '')); return m ? `${m[1]}.js:${m[2]}` : ''; };

/* one clean report out of whatever arrived */
function clean(raw) {
  const d = obj(raw);
  const stop = obj(d.stop), dev = obj(d.device);
  const games = (Array.isArray(d.games) ? d.games : []).slice(0, 12).map((g) => ({
    mode: oneOf(g && g.mode, MODES), min: num(g && g.min, 1e4), lvl: num(g && g.lvl, 200) || 1, words: num(g && g.words, 1e5),
    best: num(g && g.best, 15), score: num(g && g.score, 1e8), end: oneOf(g && g.end, ['zapped', 'abandoned']),
  })).filter((g) => g.mode);
  return {
    id: /^p[a-z0-9]{4,12}$/.test(d.id) ? d.id : '', game: word(d.game, 12), sent: word(d.sent, 10),
    sessions: num(d.sessions, 1e5), days: num(d.days, 1e4), playMin: num(d.playMin, 1e6), openMin: num(d.openMin, 1e6), medSessionMin: num(d.medSessionMin, 1e4),
    device: oneOf(dev.device, ['phone', 'tablet', 'desktop'], 'unknown'), installed: dev.installed === true, sound: d.sound !== false,
    firsts: keep(d.firsts, FIRST_KEY, 1e5),
    counts: keep(d.counts, COUNT_KEY, 1e6),
    stop: { mode: oneOf(stop.mode, [...MODES, 'menu'], 'menu'), lvl: num(stop.lvl, 200), words: num(stop.words, 1e5), over: stop.over === true, min: num(stop.min, 1e6) },
    errors: { n: num(obj(d.errors).n, 1e5), last: errWhere(obj(d.errors).last) },
    games,
  };
}

function aggregate(reports) {
  // a journal is cumulative: keep each player's latest report
  const byPlayer = new Map();
  for (const r of reports) {
    const c = clean(r && r.data);
    if (!c.id) continue;
    const prev = byPlayer.get(c.id);
    if (!prev || (r.issue || 0) > prev.issue) byPlayer.set(c.id, { issue: r.issue || 0, c });
  }
  const players = [...byPlayer.values()].map((p) => p.c);
  const games = players.flatMap((p) => p.games);
  const sum = (k) => players.reduce((s, p) => s + (p.counts[k] || 0), 0);
  const S = {
    reports: reports.length, players: players.length,
    hours: Math.round(players.reduce((s, p) => s + p.playMin, 0) / 6) / 10,
    medPlayMin: median(players.map((p) => p.playMin)), medSessionMin: median(players.map((p) => p.medSessionMin).filter(Boolean)),
    medSessions: median(players.map((p) => p.sessions)), returning: players.filter((p) => p.days >= 2).length,
    words: sum('words'), invalidPer100: 0, avgLen: 0,
    bestLevel: {}, stopLevel: {}, stopWhere: {}, modes: { Classic: sum('games:classic'), Action: sum('games:action') },
    ends: {}, gameLevels: { Classic: [], Action: [] }, lengths: {}, inputs: {}, firsts: {}, gems: {}, sparks: {},
    intro: {}, devices: {}, installed: 0, soundOff: 0, errors: 0, errorMsgs: {}, versions: {},
  };
  S.invalidPer100 = S.words ? Math.round((sum('invalid') / S.words) * 1000) / 10 : 0;
  S.avgLen = S.words ? Math.round((sum('letters') / S.words) * 100) / 100 : 0;
  for (const p of players) {
    tally(S.bestLevel, String(p.games.reduce((m, g) => Math.max(m, g.lvl), 1)));
    if (p.stop.mode === 'menu') tally(S.stopWhere, 'on the menu');
    else { tally(S.stopWhere, p.stop.over ? 'on a game-over screen' : `mid-game (${p.stop.mode})`); tally(S.stopLevel, String(p.stop.lvl || 1)); }
    for (const [k, v] of Object.entries(p.firsts)) (S.firsts[k] = S.firsts[k] || []).push(v);
    for (const [k, v] of Object.entries(p.counts)) {
      if (k.startsWith('len:')) tally(S.lengths, k.slice(4), v);
      else if (k.startsWith('input:')) tally(S.inputs, k.slice(6), v);
      else if (k.startsWith('gem:')) tally(S.gems, k.slice(4), v);
      else if (k.startsWith('intro:')) tally(S.intro, k.slice(6), v);
    }
    tally(S.sparks, 'appeared', p.counts.sparks || 0);
    tally(S.sparks, 'grounded in a word', p.counts.grounded || 0);
    tally(S.sparks, 'zapped the robot', (p.counts['zapped:classic'] || 0) + (p.counts['zapped:action'] || 0));
    tally(S.devices, p.device);
    if (p.installed) S.installed++;
    if (!p.sound) S.soundOff++;
    S.errors += p.errors.n; if (p.errors.last) tally(S.errorMsgs, p.errors.last);
    tally(S.versions, p.game || '?');
  }
  for (const g of games) {
    tally(S.ends, g.end === 'zapped' ? 'zapped' : g.end === 'abandoned' ? 'restarted or abandoned' : 'still going');
    S.gameLevels[g.mode === 'classic' ? 'Classic' : 'Action'].push(g.lvl);
  }
  return S;
}

/* ---------- the page ---------- */
const LEN_LABEL = (k) => (k === '10' ? '10+ letters' : `${k} letters`);
const MILESTONE = (k) => ({
  game: 'first game', word: 'first word', len6: 'first 6-letter word', len8: 'first 8-letter word', grounded: 'first spark grounded',
  zapped: 'first time zapped', bonus: 'first Bonus Word', stash: 'first stash unlocked', stashDone: 'first stash completed', scramble: 'first reshuffle',
  'gem:mint': 'first Mint gem', 'gem:amber': 'first Amber gem', 'gem:cobalt': 'first Cobalt gem', 'gem:prism': 'first Prism gem',
}[k] || (k.startsWith('level') ? `reached level ${k.slice(5)}` : k));

function bars(o, opts = {}) {
  const rows = Object.entries(o).filter(([, v]) => v > 0)
    .sort(opts.byKey ? (a, b) => (+a[0] || 0) - (+b[0] || 0) || a[0].localeCompare(b[0]) : (a, b) => b[1] - a[1]).slice(0, opts.top || 20);
  if (!rows.length) return opts.quiet ? '' : '<p class="none">No reports yet.</p>';
  const max = Math.max(...rows.map((r) => r[1]));
  return '<div class="bars">' + rows.map(([k, v]) => `<div class="bar"><span class="k">${esc(opts.label ? opts.label(k) : k)}</span><span class="track"><span class="fill" style="width:${((v / max) * 100).toFixed(1)}%"></span></span><span class="v">${esc(Math.round(v * 10) / 10)}</span></div>`).join('') + '</div>';
}

function page(S, generated) {
  const tile = (n, label) => `<div class="tile"><div class="n">${esc(n)}</div><div class="l">${esc(label)}</div></div>`;
  const firstsMed = Object.fromEntries(Object.entries(S.firsts).filter(([, a]) => a.length).map(([k, a]) => [k, median(a)]));
  const levelMed = { Classic: median(S.gameLevels.Classic), Action: median(S.gameLevels.Action) };
  const inputTotal = Object.values(S.inputs).reduce((a, b) => a + b, 0) || 1;
  const inputPct = Object.fromEntries(Object.entries(S.inputs).map(([k, v]) => [{ tap: 'tapping tiles', drag: 'dragging across', type: 'typing' }[k] || k, (v / inputTotal) * 100]));
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Vowel Play · what players have learned</title>
<link rel="icon" href="../icon.svg" type="image/svg+xml">
<style>
  :root{--bg:#120f1c; --panel:#1b1629; --line:#2e2742; --text:#efeafb; --dim:#9d94b8; --accent:#8d6bff; --good:#2fd6a6; --volt:#ffe45c;}
  *{box-sizing:border-box} body{margin:0; background:radial-gradient(60% 40% at 80% 0%, #2a1f4a, transparent 70%), var(--bg); color:var(--text); font:14px/1.5 "Segoe UI", system-ui, -apple-system, sans-serif; min-height:100vh;}
  main{max-width:1000px; margin:0 auto; padding:28px 18px 60px;}
  h1{margin:0 0 4px; font-size:28px; letter-spacing:.01em;} h1 span{color:var(--volt);}
  h2{font-size:13px; text-transform:uppercase; letter-spacing:.1em; color:var(--dim); margin:26px 0 10px; border-bottom:1px solid var(--line); padding-bottom:6px;}
  .sub{color:var(--dim); margin:0 0 18px;} a{color:#b9a8ff;}
  .tiles{display:grid; grid-template-columns:repeat(auto-fit, minmax(150px, 1fr)); gap:10px;}
  .tile{background:var(--panel); border:1px solid var(--line); border-radius:14px; padding:12px 14px;}
  .tile .n{font-size:26px; font-weight:800;} .tile .l{color:var(--dim); font-size:12px;}
  .cols{display:grid; grid-template-columns:repeat(auto-fit, minmax(300px, 1fr)); gap:4px 22px;}
  .bars{display:flex; flex-direction:column; gap:5px;}
  .bar{display:grid; grid-template-columns:160px 1fr 56px; gap:8px; align-items:center; font-size:13px;}
  .bar .k{overflow:hidden; text-overflow:ellipsis; white-space:nowrap;}
  .bar .track{background:#241d36; border-radius:99px; height:12px; overflow:hidden;}
  .bar .fill{display:block; height:100%; border-radius:99px; background:linear-gradient(90deg, var(--accent), var(--good));}
  .bar .v{color:var(--dim); text-align:right; font-variant-numeric:tabular-nums;}
  .none, .note{color:var(--dim); font-style:italic; margin:4px 0 8px;}
</style></head><body><main>
<h1>What players have <span>learned</span></h1>
<p class="sub">Built from anonymous field reports sent from inside <a href="../">Vowel Play</a> (Stats → Send a field report). Each player counts once, by their latest report. No words are ever sent, only their lengths. Updated ${esc(generated)}.</p>
<div class="tiles">
${tile(S.players, 'players who sent a report')}${tile(S.hours, 'hours played, all told')}${tile(S.medPlayMin, 'median minutes per player')}
${tile(S.medSessionMin, 'median session, minutes')}${tile(S.medSessions, 'median sessions per player')}${tile(S.returning, 'came back on another day')}
${tile(S.words.toLocaleString('en-US'), 'words made')}${tile(S.avgLen, 'average word length')}${tile(S.invalidPer100, 'rejected tries per 100 words')}
</div>
<div class="cols">
  <section><h2>How far players get</h2><p class="note">Best level each player reached.</p>${bars(S.bestLevel, { byKey: true, label: (k) => 'Level ' + k })}</section>
  <section><h2>Where play last stopped</h2><p class="note">Where each player was when they last closed the game.</p>${bars(S.stopWhere)}${bars(S.stopLevel, { byKey: true, quiet: true, label: (k) => 'Level ' + k })}</section>
  <section><h2>Modes</h2><p class="note">Games started. Median level reached: Classic ${esc(levelMed.Classic || '—')}, Action ${esc(levelMed.Action || '—')}.</p>${bars(S.modes)}</section>
  <section><h2>How games end</h2>${bars(S.ends)}</section>
  <section><h2>Word lengths</h2>${bars(S.lengths, { byKey: true, label: LEN_LABEL })}</section>
  <section><h2>How words get made</h2><p class="note">Share of words, by input.</p>${bars(inputPct)}</section>
  <section><h2>Sparks</h2>${bars(S.sparks)}</section>
  <section><h2>Gems earned</h2>${bars(S.gems, { label: (k) => ({ mint: 'Mint ●', amber: 'Amber ▲', cobalt: 'Cobalt ◆', prism: 'Prism ★' }[k] || k) })}</section>
  <section><h2>Time to each milestone</h2><p class="note">Median minutes of play before it first happened.</p>${bars(firstsMed, { label: MILESTONE, top: 24 })}</section>
  <section><h2>The first-play intro</h2>${bars(S.intro)}</section>
  <section><h2>Devices</h2>${bars(S.devices)}<p class="note">${esc(S.installed)} installed to a home screen · ${esc(S.soundOff)} play with sound off.</p></section>
  <section><h2>Errors players hit</h2><p class="note">${esc(S.errors)} in total. Shown by where in the code they happened.</p>${bars(S.errorMsgs, { top: 8 })}</section>
</div>
<p class="sub" style="margin-top:30px">${esc(S.reports)} reports from ${esc(S.players)} players · versions: ${esc(Object.keys(S.versions).join(', ') || '—')}</p>
</main></body></html>
`;
}

/* write the page and its data. A run with nothing new keeps the old date, so the files come out
   byte-for-byte the same and the workflow has nothing to commit. */
function build(reports, outDir, today) {
  const S = aggregate(Array.isArray(reports) ? reports : []);
  fs.mkdirSync(outDir, { recursive: true });
  let prev = null;
  try { prev = JSON.parse(fs.readFileSync(path.join(outDir, 'data.json'), 'utf8')); } catch (e) { prev = null; }
  const same = !!prev && (({ generated, ...rest }) => JSON.stringify(rest))(prev) === JSON.stringify(S);
  const generated = same && typeof prev.generated === 'string' ? prev.generated : today;
  fs.writeFileSync(path.join(outDir, 'index.html'), page(S, generated));
  fs.writeFileSync(path.join(outDir, 'data.json'), JSON.stringify({ generated, ...S }, null, 1) + '\n');
  return { S, changed: !same };
}
if (require.main === module) {
  const [input, outDir] = process.argv.slice(2);
  let reports = [];
  try { reports = JSON.parse(fs.readFileSync(input, 'utf8')); } catch (e) { reports = []; }
  const { S, changed } = build(reports, outDir, new Date().toISOString().slice(0, 10));
  console.log(`stats: ${S.players} players, ${S.reports} reports${changed ? '' : ' (nothing new)'}`);
}
module.exports = { clean, aggregate, page, build };
