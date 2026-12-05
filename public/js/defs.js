/* ---------- word definitions ----------
   Every 5 to 10 words (picked at random), Sprocket says what one of your words means. It uses
   its own short definitions first (data/defs.json, some of them silly). For other words it asks
   the Free Dictionary API (dictionaryapi.dev, which draws on Wiktionary) and keeps the briefest
   of its first few senses. Words it has already defined are skipped, so repeats are rare. */
import { store } from './store.js';

const API = 'https://api.dictionaryapi.dev/api/v2/entries/en/';
const SEEN_KEY = 'defsSeen';
const MAX_SEEN = 400;
// keep the fallback definitions family-friendly
const SKIP = /\b(sex|sexual|genital|penis|vagina|drug|kill|murder|slur|offensive|vulgar|obscene|derogatory)\b/i;

let curated = null;
const loading = fetch('data/defs.json').then((r) => r.json()).then((d) => { curated = d; }).catch(() => { curated = {}; });

const nextGap = () => 5 + Math.floor(Math.random() * 6); // 5..10 words

export class Definer {
  constructor() {
    this.left = nextGap();
    this.seen = new Set(store.get(SEEN_KEY, []));
    this.busy = false;
  }
  remember(w) {
    this.seen.add(w);
    store.set(SEEN_KEY, [...this.seen].slice(-MAX_SEEN));
  }
  // A word was made. Resolves to { word, text, own } when it's time for a definition, else null.
  // If this word can't be defined, it tries again on the next word.
  async word(w) {
    this.left--;
    if (this.left > 0 || this.busy || this.seen.has(w)) return null;
    this.busy = true;
    try {
      await loading;
      let text = curated[w] || null;
      const own = !!text;
      if (!text) text = await lookUp(w);
      if (!text) return null;
      this.left = nextGap();
      this.remember(w);
      return { word: w, text, own };
    } finally { this.busy = false; }
  }
}

async function lookUp(w) {
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 2500);
    const r = await fetch(API + encodeURIComponent(w), { signal: ctl.signal, credentials: 'omit' });
    clearTimeout(t);
    if (!r.ok) return null;
    const data = await r.json();
    const defs = [];
    for (const entry of data || []) for (const m of entry.meanings || []) for (const d of m.definitions || []) if (d.definition) defs.push(d.definition);
    const pickable = defs.filter((d) => !SKIP.test(d) && d.length <= 140 && !/^(plural|alternative|obsolete|archaic|misspelling) /i.test(d));
    if (!pickable.length) return null;
    // the briefest of the first few senses (the first one is sometimes an odd, narrow meaning)
    let text = pickable.slice(0, 3).sort((x, y) => x.length - y.length)[0].trim();
    if (!/[.!?]$/.test(text)) text += '.';
    return text[0].toUpperCase() + text.slice(1);
  } catch { return null; }
}
