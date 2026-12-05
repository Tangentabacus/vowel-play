#!/usr/bin/env node
/* The leaderboard's referee. Fetches games waiting on the collector, replays each one move by move
   with the exact rules (public/js/game.js), word list and stashes of the build it was played on
   (read from git at that commit), and reports which ones check out. Only games whose replay gives
   the claimed score stay on the weekly board.

     STATS_URL=... STATS_TOKEN=... node tools/verify-runs.mjs
     node tools/verify-runs.mjs --file runs.json [--dev]     (check runs from a file, print results)

   --dev also accepts builds marked 'dev' (local test copies), using the working tree. */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : null; };
const DEV = process.argv.includes('--dev');
const tmp = mkdtempSync(join(tmpdir(), 'vp-verify-'));
const builds = new Map();

const git = (spec) => execFileSync('git', ['show', spec], { cwd: root, maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] }).toString('utf8');
const file = (v, path) => (v === 'dev' ? readFileSync(join(root, path), 'utf8') : git(`${v}:${path}`));

// The rules, words and stashes of one build.
async function build(v) {
  if (builds.has(v)) return builds.get(v);
  const p = (async () => {
    if (v === 'dev' && !DEV) throw new Error('dev builds are not ranked');
    if (!/^([0-9a-f]{8}|dev)$/.test(v)) throw new Error('unknown build');
    const src = file(v, 'public/js/game.js');
    const path = join(tmp, `game-${v}.mjs`);
    writeFileSync(path, src);
    const G = await import(pathToFileURL(path).href);
    if (!G.Game || !G.Game.prototype.run) throw new Error('build has no replays');
    const list = file(v, 'public/data/words.txt').split(/\r?\n/).filter(Boolean);
    const set = new Set(list);
    const dict = {
      list, common: file(v, 'public/data/common.txt').split(/\r?\n/).filter(Boolean),
      has: (w) => set.has(w),
      hasPrefix(q) { let lo = 0, hi = list.length; while (lo < hi) { const m = (lo + hi) >> 1; if (list[m] < q) lo = m + 1; else hi = m; } return lo < list.length && list[lo].startsWith(q); },
    };
    const hoards = JSON.parse(file(v, 'public/data/hoards.json'));
    return { G, dict, hoards };
  })();
  builds.set(v, p);
  return p;
}

// Starting stash progress, limited to real stashes and their real words.
function cleanHoards(h, hoards) {
  const out = {};
  for (const s of hoards) {
    const got = Array.isArray(h?.[s.id]) ? h[s.id].filter((w) => s.words.includes(w)) : [];
    if (got.length) out[s.id] = [...new Set(got)];
  }
  return out;
}

export async function verify(r) {
  const run = r.run;
  const bad = (reason) => ({ gid: r.gid, score: r.score, ok: false, reason });
  try {
    if (!run || run.mode !== r.mode || run.score !== r.score || run.level !== r.level || run.v !== r.v) return bad('mismatched record');
    const { G, dict, hoards } = await build(run.v);
    const g = new G.Game(run.mode, dict, hoards, cleanHoards(run.hoards, hoards)).start({ seed: run.seed, version: run.v });
    g.listener = () => {};
    let lastT = -1;
    const wordTimes = [];
    for (const e of run.log) {
      if (!Array.isArray(e)) return bad('bad move');
      const [kind, t, ids] = e;
      if (g.over) return bad('moves after the game ended');
      if (typeof t !== 'number' || !Number.isFinite(t) || t < lastT) return bad('time went backwards');
      lastT = t;
      if (run.mode === 'action') {
        if (!Number.isInteger(t) || t > 360000) return bad('bad step');
        while (g.steps < t && !g.over) g.tick();
        if (g.over) return bad('moves after the zap');
      }
      if (kind === 'w') {
        if (!Array.isArray(ids) || !ids.length || ids.length > 25 || !ids.every(Number.isInteger)) return bad('bad word move');
        g.selection = ids.slice();
        if (!g.submit(t)) return bad('a word that is not on the board or not in the dictionary');
        wordTimes.push(run.mode === 'action' ? t * G.STEP : t);
      } else if (kind === 's') g.scramble(t);
      else return bad('unknown move');
    }
    if (g.score !== run.score || g.level !== run.level) return bad(`replay scores ${g.score} (level ${g.level}), not ${run.score}`);
    // Humans need a moment per word. Lots of near-instant words means a program played.
    const gaps = wordTimes.slice(1).map((t, i) => t - wordTimes[i]);
    if (gaps.length >= 15 && gaps.filter((x) => x < 0.8).length > gaps.length * 0.3) return bad('words came faster than a person can play');
    return { gid: r.gid, score: r.score, ok: true, reason: '' };
  } catch (err) {
    return bad(String(err.message || err).split(/\r?\n/)[0].slice(0, 100));
  }
}

async function main() {
  let runs;
  const base = (process.env.STATS_URL || '').replace(/\/+$/, ''), token = process.env.STATS_TOKEN || '';
  if (arg('file')) runs = JSON.parse(readFileSync(arg('file'), 'utf8'));
  else {
    if (!base || !token) { console.log('STATS_URL / STATS_TOKEN not set: nothing to check'); return; }
    const res = await fetch(`${base}/pending`, { headers: { authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error(`pending: HTTP ${res.status}`);
    runs = await res.json();
  }
  const verdicts = [];
  for (const r of runs) verdicts.push(await verify(r));
  const good = verdicts.filter((v) => v.ok).length;
  // (this log is public on GitHub, so it never prints game or player ids)
  for (const v of verdicts) if (!v.ok) console.log(`rejected a game claiming ${v.score}: ${v.reason}`);
  console.log(`checked ${verdicts.length}: ${good} passed, ${verdicts.length - good} rejected`);
  if (arg('file')) { console.log(JSON.stringify(verdicts)); return; }
  if (verdicts.length) {
    const res = await fetch(`${base}/verdict`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(verdicts) });
    if (!res.ok) throw new Error(`verdict: HTTP ${res.status}`);
  }
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
