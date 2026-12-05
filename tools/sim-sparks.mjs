#!/usr/bin/env node
// Plays many bot games to tune the spark curve (SPARK in public/js/game.js).
//
//   node tools/sim-sparks.mjs [--games 150] [--mode classic|action] [--game path/to/game.js] [--set '{"rateMax":0.3}']
//
// Three bots, roughly matching real players:
//   casual  - mostly 3-5 letter words, only deals with a spark when it reaches the bottom
//   decent  - 4-7 letter words, grounds sparks once they're halfway down
//   skilled - the best-scoring word up to 8 letters, grounds sparks early
// "No way out" counts losses where a spark sat on the bottom with no word through it: the
// unfair kind of loss we want to keep rare.
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const GAMES = +arg('games', 150);
const MODE = arg('mode', 'classic');
const gamePath = resolve(arg('game', join(root, 'public/js/game.js')));
const G = await import(pathToFileURL(gamePath));
if (G.SPARK && arg('set')) Object.assign(G.SPARK, JSON.parse(arg('set')));

const list = readFileSync(join(root, 'public/data/words.txt'), 'utf8').split(/\r?\n/).filter(Boolean);
const dict = {
  list, set: new Set(list), common: readFileSync(join(root, 'public/data/common.txt'), 'utf8').split(/\r?\n/).filter(Boolean),
  has(w) { return this.set.has(w); },
  hasPrefix(p) { let lo = 0, hi = list.length; while (lo < hi) { const m = (lo + hi) >> 1; if (list[m] < p) lo = m + 1; else hi = m; } return lo < list.length && list[lo].startsWith(p); },
};
const hoards = JSON.parse(readFileSync(join(root, 'public/data/hoards.json'), 'utf8'));
const rand = (a) => a[Math.floor(Math.random() * a.length)];

function candidates(game, maxLen) {
  const out = [];
  const visit = (c, r, path, str) => {
    if (str.length >= 3 && dict.has(str)) out.push({ path: [...path], word: str });
    if (str.length >= maxLen || !dict.hasPrefix(str)) return;
    for (const [nc, nr] of G.neighbors(c, r)) {
      const t = game.cols[nc][nr];
      if (path.includes(t.id)) continue;
      path.push(t.id); visit(nc, nr, path, str + t.ch); path.pop();
    }
  };
  for (const { t, c, r } of game.tiles()) visit(c, r, [t.id], t.ch);
  return out;
}

const sparkInfo = (game) => game.sparks().map((p) => ({ id: p.t.id, r: p.r, warned: !!p.t.warned }));
const usesAny = (cand, ids) => cand.path.some((id) => ids.includes(id));
const score = (game, cand) => game.scoreFor(cand.path.map((id) => game.find(id)));

const BOTS = {
  casual: {
    maxLen: 6, think: 7,
    choose(game, cands, sp) {
      const warned = sp.filter((s) => s.warned).map((s) => s.id);
      if (warned.length) { const w = cands.filter((c) => usesAny(c, warned)); return w.length ? rand(w) : rand(cands); }
      const pick = Math.random();
      const len = pick < 0.32 ? 3 : pick < 0.72 ? 4 : pick < 0.93 ? 5 : 6;
      const sameLen = cands.filter((c) => c.word.length === len);
      return rand(sameLen.length ? sameLen : cands);
    },
  },
  decent: {
    maxLen: 7, think: 5.5,
    choose(game, cands, sp) {
      const warned = sp.filter((s) => s.warned).map((s) => s.id);
      if (warned.length) { const w = cands.filter((c) => usesAny(c, warned)); if (w.length) return w.sort((a, b) => score(game, b) - score(game, a))[0]; }
      const low = sp.filter((s) => s.r >= 4).map((s) => s.id);
      if (low.length) { const w = cands.filter((c) => usesAny(c, low)); if (w.length) return rand(w); }
      const ranked = cands.map((c) => [score(game, c), c]).sort((a, b) => b[0] - a[0]);
      return rand(ranked.slice(0, Math.max(1, Math.ceil(ranked.length * 0.3))))[1];
    },
  },
  skilled: {
    maxLen: 8, think: 4.5,
    choose(game, cands, sp) {
      const warned = sp.filter((s) => s.warned).map((s) => s.id);
      const pool = warned.length && cands.some((c) => usesAny(c, warned)) ? cands.filter((c) => usesAny(c, warned)) : cands;
      let best = null, bv = -1;
      for (const c of pool) {
        let v = score(game, c);
        for (const s of sp) if (c.path.includes(s.id)) v += 60 + 30 * s.r; // ground sparks early, lower ones first
        if (v > bv) { bv = v; best = c; }
      }
      return best;
    },
  },
};

function play(bot, mode) {
  const game = new G.Game(mode, dict, hoards, {}).start();
  game.listener = () => {};
  let turns = 0, noWayOut = false, sparkSum = 0;
  const MAX_TURNS = 350, MAX_TIME = 60 * 30;
  while (!game.over && turns < MAX_TURNS && (mode === 'classic' || game.time < MAX_TIME)) {
    const think = bot.think * (0.6 + Math.random() * 0.8);
    if (mode === 'action') {
      for (let t = 0; t < think && !game.over; t += G.STEP || 0.1) game.tick(0.1);
      if (game.over) break;
    } else if (game.advance) game.advance(think); // Classic: the combo battery runs on this clock
    const cands = candidates(game, bot.maxLen);
    const sp = sparkInfo(game);
    sparkSum += sp.length;
    if (!cands.length) { game.scramble(); turns++; continue; }
    const warned = sp.filter((s) => s.warned).map((s) => s.id);
    if (warned.length && !cands.some((c) => usesAny(c, warned))) noWayOut = true;
    game.selection = bot.choose(game, cands, sp).path;
    if (!game.submit()) throw new Error('bot played an invalid word');
    turns++;
    if (!game.over && !warned.length) noWayOut = false;
  }
  return { level: game.level, turns, lost: game.over, noWayOut: game.over && noWayOut, sparks: sparkSum / Math.max(1, turns), minutes: game.time / 60 };
}

const pct = (a, f) => Math.round((a.filter(f).length / a.length) * 100);
const q = (a, p) => { const b = [...a].sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.floor(p * b.length))]; };
console.log(`${MODE} · ${GAMES} games per bot · ${gamePath.split(/[\\/]/).slice(-3).join('/')}${arg('set') ? ' · ' + arg('set') : ''}`);
for (const [name, bot] of Object.entries(BOTS)) {
  const runs = Array.from({ length: GAMES }, () => play(bot, MODE));
  const lv = runs.map((r) => r.level);
  console.log(
    `${name.padEnd(8)} level p25/med/p75 ${q(lv, 0.25)}/${q(lv, 0.5)}/${q(lv, 0.75)}` +
    ` · reach L5 ${pct(runs, (r) => r.level >= 5)}% L10 ${pct(runs, (r) => r.level >= 10)}% L15 ${pct(runs, (r) => r.level >= 15)}%` +
    ` · survived ${pct(runs, (r) => !r.lost)}% · no-way-out ${pct(runs, (r) => r.noWayOut)}%` +
    ` · sparks on board ${(runs.reduce((s, r) => s + r.sparks, 0) / runs.length).toFixed(2)}` +
    (MODE === 'action' ? ` · minutes med ${q(runs.map((r) => r.minutes), 0.5).toFixed(1)}` : ` · turns med ${q(runs.map((r) => r.turns), 0.5)}`),
  );
}
