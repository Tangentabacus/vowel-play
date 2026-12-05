/* ---------- word definitions ----------
   Every 5 to 10 words (picked at random), Sprocket says what one of your words means. It uses
   its own short definitions first (data/defs.json, some of them silly). For other words it asks
   the Free Dictionary API (dictionaryapi.dev, which draws on Wiktionary) and keeps the briefest
   of its first few senses. Words it has already defined are skipped, so repeats are rare.
   define(word) looks one up on request, for the word list. */
import { store } from './store.js';

const API = 'https://api.dictionaryapi.dev/api/v2/entries/en/';
const SEEN_KEY = 'defsSeen';
const MAX_SEEN = 400;
// keep the fallback definitions family-friendly
const SKIP = /\b(sex|sexual|genital|penis|vagina|drug|kill|murder|slur|offensive|vulgar|obscene|derogatory|defecat\w*|urinat\w*|excrement|feces|faeces|fart\w*|buttocks|anus)\b/i;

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
  // On request (a word tapped in the word list): its definition, or null if none can be found.
  async define(w) {
    if (!this.cache) this.cache = new Map();
    if (!this.cache.has(w)) {
      this.cache.set(w, (async () => {
        await loading;
        // plurals and past tenses often have no entry of their own: try the base word too
        for (const v of [w, ...baseForms(w)]) {
          const text = curated[v] || (await lookUp(v));
          if (text) return v === w ? text : `(${v.toUpperCase()}) ${text}`;
        }
        return null;
      })());
    }
    const text = await this.cache.get(w);
    if (!text) this.cache.delete(w); // offline? try again next time
    return text;
  }
}

// Likely base words for an inflected word: ropes → rope, boxes → box, jumped → jump, baking → bake.
function baseForms(w) {
  const out = [];
  if (/ies$/.test(w)) out.push(w.slice(0, -3) + 'y');
  if (/es$/.test(w)) out.push(w.slice(0, -2));
  if (/s$/.test(w) && !/ss$/.test(w)) out.push(w.slice(0, -1));
  if (/ied$/.test(w)) out.push(w.slice(0, -3) + 'y');
  if (/ed$/.test(w)) out.push(w.slice(0, -2), w.slice(0, -1));
  if (/ing$/.test(w)) out.push(w.slice(0, -3), w.slice(0, -3) + 'e');
  return [...new Set(out)].filter((x) => x.length >= 3).slice(0, 3);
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
