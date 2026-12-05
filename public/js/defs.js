/* ---------- word definitions ----------
   Every 5 to 10 words (picked at random), Sprocket says what one of your words means. It uses
   its own short definitions first (data/defs.json: every stash word and many common words,
   written to be accurate, some of them silly). For other words it asks
   the Free Dictionary API (dictionaryapi.dev, which draws on Wiktionary) and uses the word's main
   meaning (its first sense), not slang or rare ones. Words it has already defined are skipped, so repeats are rare.
   define(word) looks one up on request, for the word list. */
import { store } from './store.js';

const API = 'https://api.dictionaryapi.dev/api/v2/entries/en/';
const SEEN_KEY = 'defsSeen';
const MAX_SEEN = 400;
// keep the fallback definitions family-friendly
const SKIP = /\b(sex\w*|genital|alluring|seductive|penis|vagina|drug|kill|murder|slur|offensive|vulgar|obscene|derogatory|defecat\w*|urinat\w*|excrement|feces|faeces|fart\w*|buttocks|anus)\b/i;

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
      const own = !!curated[w];
      const text = await this.define(w);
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
        // plurals and past tenses often have no entry of their own: try the base word too.
        // Sprocket's own definitions come first (for the word or its base), then the dictionary.
        const forms = [w, ...baseForms(w)];
        const label = (v, text) => (v === w ? text : `(${v.toUpperCase()}) ${text}`);
        for (const v of forms) if (curated[v]) return label(v, curated[v]);
        for (const v of forms) { const text = await lookUp(v); if (text) return label(v, text); }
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

// Labels that mean "not the everyday meaning".
const ODD = /^\(?(slang|informal|colloquial|archaic|obsolete|dated|rare|dialect|nonstandard|figurative|vulgar|offensive|plural of|alternative|misspelling|abbreviation|initialism)\b/i;

// Make a dictionary sense readable: drop leading labels like "(usually in the plural)", Latin
// names like ", Pisum sativum," and family names like "(Fabaceae)".
function tidy(d) {
  let t = d.trim().replace(/^(\([^)]*\)\s*)+/, '');
  t = t.replace(/,\s*[A-Z][a-z]+ [a-z]{3,}(?: var\. [a-z]+)?,/g, ',')
    .replace(/\s*\((?:genus |family |order )?[A-Z][a-z]+(?: [a-z]+)?(?: var\. [a-z]+)?\)/g, '')
    .replace(/\s+,/g, ',').replace(/,\s*,/g, ',').replace(/\s{2,}/g, ' ').trim();
  if (!/[.!?]$/.test(t)) t += '.';
  return t[0].toUpperCase() + t.slice(1);
}

// Words in a stash should be defined in that stash's sense: HUSKY the dog, not a husky voice.
const THEME = {
  dogs: /\bdogs?\b|\bbreed|hound|puppy/i, cats: /\bcats?\b|feline|kitten/i, birds: /\bbirds?\b/i,
  fruit: /fruit|berry|berries/i, veggies: /vegetable|plant|root|leaf|leaves|bean|seed|bulb|tuber|stalk/i,
  cheese: /cheese|curd|milk/i, pasta: /pasta|noodle|sauce|dumpling/i, diner: /food|dish|meal|bread|fried|cooked|sauce|cake|soup|sandwich|snack|drink|breakfast|dessert/i,
  sports: /sport|game|race|ball|competition|played|athlet/i, jewels: /\bgem|stone|mineral|metal|jewel|ornament|worn/i,
  bugs: /insect|arthropod|spider|worm|larva|beetle|invertebrate|mollusc|mollusk/i, trees: /\btrees?\b|wood|shrub|conifer|plant|seed|nut/i,
  traffic: /vehicle|\bcar\b|boat|ship|aircraft|cart|carriage|train|cycle|motor/i, dance: /danc/i, flowers: /flower|plant|petal|bloom|blossom|shrub/i,
  critters: /animal|mammal|bird|reptile/i, ocean: /fish|sea|marine|ocean|shell|crustacean|mammal|seaweed|reef/i,
  sweets: /cake|bread|pastry|baked|dough|sweet|dessert|bun/i, snacks: /food|snack|sweet|baked|nut|fruit|chip/i,
  music: /music|instrument|sound|song|played/i, myth: /myth|legend|folklore|creature|being|spirit|monster|fairy|giant/i,
  garden: /plant|flower|garden|soil|leaf|seed|grow/i, kitchen: /kitchen|cook|utensil|container|vessel|dish|pan|pot|tool/i,
  wardrobe: /garment|clothing|worn|wear|cloth|shoe|hat/i, toolbox: /tool|instrument|device|fastener|implement/i,
  space: /space|star|planet|orbit|sky|astronom|moon|sun|galax/i, weather: /weather|wind|rain|snow|storm|cloud|air|cold|hot|sky/i,
  colors: /colou?r|shade|hue/i, games: /game|card|chess|piece|play|dice|board/i, body: /body|bone|organ|limb|human|anatomy/i,
};
let themeOf = new Map(); // word -> [regex]
export function setThemes(hoards) {
  themeOf = new Map();
  for (const h of hoards) if (THEME[h.id]) for (const w of h.words) themeOf.set(w, [...(themeOf.get(w) || []), THEME[h.id]]);
}

// A sense, cut to its first sentence and to a readable length.
function shorten(d) {
  let t = d.split(/(?<=[a-z)\]])\.\s+(?=[A-Z])/)[0];
  if (t.length > 150) {
    const cut = Math.max(t.lastIndexOf(',', 140), t.lastIndexOf(';', 140));
    t = cut > 60 ? t.slice(0, cut) : t.slice(0, t.lastIndexOf(' ', 140));
  }
  return t;
}

// The word's main meaning: the dictionary's first acceptable sense (later senses are often slang
// or specialist), or, for a stash word, the first sense that fits the stash.
export async function lookUp(w) {
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 3500);
    const r = await fetch(API + encodeURIComponent(w), { signal: ctl.signal, credentials: 'omit' });
    clearTimeout(t);
    if (!r.ok) return null;
    const data = await r.json();
    const senses = [];
    (Array.isArray(data) ? data : []).forEach((entry, e) => {
      for (const m of entry.meanings || []) for (const d of m.definitions || []) {
        const text = d.definition || '';
        if (!text || SKIP.test(text) || ODD.test(text) || /\b(these|this|that) (plants?|animals?|species)\b/i.test(text)) continue;
        senses.push({ e, text: tidy(shorten(text)) });
      }
    });
    const fit = themeOf.get(w);
    const pick = (fit && senses.find((x) => fit.some((re) => re.test(x.text)))) || senses.find((x) => x.e === 0) || null;
    return pick && pick.text.length >= 8 ? pick.text : null;
  } catch { return null; }
}
