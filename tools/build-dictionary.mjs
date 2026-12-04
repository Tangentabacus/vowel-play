#!/usr/bin/env node
// Builds the game's curated dictionary from open word lists.
//
//   node tools/build-dictionary.mjs
//
// Output (committed, and rebuilt weekly by CI so the list stays current):
//   public/data/words.txt   every playable word, sorted, one per line
//   public/data/common.txt  familiar words used for Bonus Words
//   public/data/meta.json   counts, sources and build date
//
// Curation rules:
//   * letters a-z only, 3-15 letters long (no proper nouns, hyphens, abbreviations)
//   * a word must appear in at least one trusted list
//   * offensive terms (LDNOOBW list + data/blocklist.txt) are removed
//   * data/additions.txt adds words; data/allowlist.txt rescues false positives
//   * a word containing a "q" must have it followed by "u", because the board
//     only ever deals a "Qu" tile (so impossible words never show as targets)
//
// If a source can't be fetched, the previous build is kept so deploys never break.

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'public', 'data');
const dataDir = join(root, 'data');

const SOURCES = {
  enable: 'https://raw.githubusercontent.com/dolph/dictionary/master/enable1.txt',
  wordnikIndex: 'https://api.github.com/repos/wordnik/wordlist/contents/',
  wordnikRaw: (name) => `https://raw.githubusercontent.com/wordnik/wordlist/main/${name}`,
  common: 'https://raw.githubusercontent.com/first20hours/google-10000-english/master/google-10000-english-usa-no-swears.txt',
  blocklist: 'https://raw.githubusercontent.com/LDNOOBW/List-of-Dirty-Naughty-Obscene-and-Otherwise-Bad-Words/master/en',
};

const MIN = 3, MAX = 15;

async function get(url) {
  const res = await fetch(url, { headers: { 'User-Agent': 'word-game-dictionary-builder' } });
  if (!res.ok) throw new Error(`${res.status} fetching ${url}`);
  return res.text();
}

const clean = (w) => w.trim().replace(/^"|"$/g, '').toLowerCase();
const playable = (w) => w.length >= MIN && w.length <= MAX && /^[a-z]+$/.test(w) && !/q(?!u)/.test(w);

async function localList(name) {
  const p = join(dataDir, name);
  if (!existsSync(p)) return [];
  return (await readFile(p, 'utf8')).split(/\r?\n/).map((l) => l.replace(/#.*/, '')).map(clean).filter(Boolean);
}

async function latestWordnik() {
  const listing = JSON.parse(await get(SOURCES.wordnikIndex));
  const files = listing.map((f) => f.name).filter((n) => /^wordlist-\d+\.txt$/.test(n)).sort();
  if (!files.length) throw new Error('no wordnik wordlist file found');
  const name = files[files.length - 1];
  return { name, text: await get(SOURCES.wordnikRaw(name)) };
}

async function main() {
  let enable, wordnik, common, blockText;
  try {
    [enable, wordnik, common, blockText] = await Promise.all([
      get(SOURCES.enable), latestWordnik(), get(SOURCES.common), get(SOURCES.blocklist),
    ]);
  } catch (err) {
    if (existsSync(join(out, 'words.txt'))) {
      console.warn(`! Source fetch failed (${err.message}); keeping the existing dictionary.`);
      return;
    }
    throw err;
  }

  const block = new Set([
    ...blockText.split(/\r?\n/).map(clean).filter((w) => /^[a-z]+$/.test(w)),
    ...(await localList('blocklist.txt')),
  ]);
  for (const w of await localList('allowlist.txt')) block.delete(w);

  const words = new Set();
  const add = (w) => { w = clean(w); if (playable(w) && !block.has(w)) words.add(w); };
  enable.split(/\r?\n/).forEach(add);
  wordnik.text.split(/\r?\n/).forEach(add);
  (await localList('additions.txt')).forEach(add);

  const sorted = [...words].sort();
  const commonWords = [...new Set(common.split(/\r?\n/).map(clean))]
    .filter((w) => w.length >= 5 && w.length <= 8 && words.has(w));

  await mkdir(out, { recursive: true });
  await writeFile(join(out, 'words.txt'), sorted.join('\n') + '\n');
  await writeFile(join(out, 'common.txt'), commonWords.join('\n') + '\n');
  const meta = {
    built: new Date().toISOString().slice(0, 10),
    words: sorted.length,
    common: commonWords.length,
    sources: ['ENABLE (public domain)', `Wordnik ${wordnik.name} (MIT)`, 'google-10000-english (no swears)', 'LDNOOBW blocklist (CC BY 4.0)'],
  };
  await writeFile(join(out, 'meta.json'), JSON.stringify(meta, null, 2) + '\n');
  console.log(`Built ${meta.words} words (${meta.common} bonus-word candidates) from ${wordnik.name}.`);

  // Sanity check: every collection word must be playable.
  const coll = JSON.parse(await readFile(join(root, 'public', 'data', 'hoards.json'), 'utf8').catch(() => '[]'));
  const missing = coll.flatMap((h) => h.words.filter((w) => !words.has(w)).map((w) => `${h.name}: ${w}`));
  if (missing.length) {
    console.error('! Collection words missing from the dictionary:\n  ' + missing.join('\n  '));
    process.exitCode = 1;
  }
}

main().catch((err) => { console.error(err); process.exit(1); });
