#!/usr/bin/env node
/* Builds the game's own definitions from WordNet (Princeton's free English dictionary), so a
   tapped word can be looked up instantly, offline, with no rate limit. Writes one small file per
   first letter, public/data/defs/a.json ... z.json, which the game loads only when needed.

   For each word in the game's word list, it takes the word's most common meaning (WordNet ranks
   senses by how often they're used), skips crude senses, and trims examples and clutter.

     npm install --prefix /tmp/wn wordnet-db@3.1.14
     node tools/build-defs.mjs --wordnet /tmp/wn/node_modules/wordnet-db/dict

   WordNet 3.0 Copyright 2006 by Princeton University. All rights reserved. Its license is in
   public/data/defs/LICENSE-WordNet.txt and must ship with the files. */
import { mkdirSync, readFileSync, writeFileSync, copyFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : null; };
const dir = arg('wordnet');
if (!dir || !existsSync(join(dir, 'index.noun'))) { console.error('usage: node tools/build-defs.mjs --wordnet <WordNet dict folder>'); process.exit(1); }

const game = new Set(readFileSync(join(root, 'public/data/words.txt'), 'utf8').split(/\r?\n/).filter(Boolean));
// keep it family-friendly: a sense that mentions any of these is skipped for the next one
const SKIP = /\b(sex\w*|genital\w*|penis|vagina|vulva|testicle\w*|anus|buttocks|feces|faeces|excrement|defecat\w*|urinat\w*|copulat\w*|intercourse|prostitut\w*|obscen\w*|vulgar\w*|offensive\w*|slur|derogatory|disparaging|ethnic|racial|drug\w*|narcotic\w*|kill\w*|murder\w*|suicide|rape\w*|naked|nude|breast\w*|erotic\w*|masturbat\w*|orgasm\w*|homosexual\w*|lesbian\w*)\b/i;

// data files: synset offset -> gloss
const glosses = {};
for (const pos of ['noun', 'verb', 'adj', 'adv']) {
  const map = new Map();
  for (const line of readFileSync(join(dir, 'data.' + pos), 'utf8').split('\n')) {
    if (!line || line.startsWith(' ')) continue;
    const bar = line.indexOf(' | ');
    if (bar < 0) continue;
    map.set(line.slice(0, 8), line.slice(bar + 3).trim());
  }
  glosses[pos] = map;
}

// "a member of the genus Canis (probably descended from the common wolf) that has been
//  domesticated by man; "the dog barked"" -> "A member of the genus Canis that has been domesticated by man."
function tidy(g) {
  let t = g.split(/;\s*"/)[0].split(/\s*"/)[0];        // drop example sentences
  t = t.split(/;\s+(?=[a-z])/)[0];                      // first part of a list of near-synonyms
  t = t.replace(/\s*\([^()]*\)/g, '').replace(/\s{2,}/g, ' ').replace(/\s+([,.;:])/g, '$1').trim().replace(/[;,:]$/, '');
  if (t.length > 140) {
    const cut = Math.max(t.lastIndexOf(',', 130), t.lastIndexOf(' that ', 130), t.lastIndexOf(' which ', 130));
    t = (cut > 50 ? t.slice(0, cut) : t.slice(0, t.lastIndexOf(' ', 130))).trim();
    // never end on a dangling little word ("...adaptations for echolocation by")
    while (/\s(by|of|to|with|and|or|the|a|an|for|in|on|at|as|from|into|that|which|its|their|is|are|being)$/i.test(t)) t = t.replace(/\s+\S+$/, '');
    t = t.replace(/[,;:]$/, '');
  }
  if (!t) return '';
  return t[0].toUpperCase() + t.slice(1) + (/[.!?]$/.test(t) ? '' : '.');
}

// index files: word -> per part of speech, its senses (most used first) and how often they're used
const best = new Map(); // word -> { tagged, text }
const ORDER = { noun: 4, verb: 3, adj: 2, adv: 1 };
for (const pos of ['noun', 'verb', 'adj', 'adv']) {
  for (const line of readFileSync(join(dir, 'index.' + pos), 'utf8').split('\n')) {
    if (!line || line.startsWith(' ')) continue;
    const f = line.trim().split(/\s+/);
    const word = f[0];
    if (!/^[a-z]+$/.test(word) || !game.has(word)) continue;
    const pCnt = +f[3];
    const tagged = +f[5 + pCnt];                 // how many times its senses were seen in real text
    const offsets = f.slice(6 + pCnt);
    let text = '';
    for (const off of offsets) {
      const g = glosses[pos].get(off);
      if (!g || SKIP.test(g)) continue;
      text = tidy(g);
      if (text.length >= 6) break;
    }
    if (!text) continue;
    const score = tagged * 10 + ORDER[pos];      // the part of speech people use most wins
    const prev = best.get(word);
    if (!prev || score > prev.score) best.set(word, { score, text });
  }
}

const out = join(root, 'public/data/defs');
mkdirSync(out, { recursive: true });
const shards = {};
for (const [w, { text }] of [...best].sort()) (shards[w[0]] ||= {})[w] = text;
let total = 0, bytes = 0;
for (const [letter, defs] of Object.entries(shards)) {
  const body = '{\n' + Object.entries(defs).map(([k, v]) => JSON.stringify(k) + ':' + JSON.stringify(v)).join(',\n') + '\n}\n';
  writeFileSync(join(out, letter + '.json'), body);
  total += Object.keys(defs).length; bytes += body.length;
}
const lic = join(dir, '..', 'LICENSE');
if (existsSync(lic)) copyFileSync(lic, join(out, 'LICENSE-WordNet.txt'));
console.log(`${total} definitions in ${Object.keys(shards).length} files, ${(bytes / 1024).toFixed(0)} KB (of ${game.size} game words)`);
