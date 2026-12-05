/* The shape of every play record, shared by the collector (worker/) and the stats builder
   (tools/build-stats.mjs). Records are untrusted (anyone can post to the collector), so a record
   keeps only the fields listed here: ids and dates must match their pattern, numbers are clamped,
   names must come from a fixed list, and the one free-text field (an error message) is cut down
   to a safe alphabet and never shown on the public page.

   Three kinds of record, each sent again (same key) as it grows:
     s  a session: one visit, from opening the game to closing it
     g  a game: one Classic or Action game, from its first word to the zap (it can span sessions)
     e  an error: one kind of error within a session, with a count                              */

export const LEN = ['3', '4', '5', '6', '7', '8', '9', '10']; // '10' means 10 or more letters
export const GEM = ['mint', 'amber', 'cobalt', 'prism'];
export const INPUT = ['tap', 'drag', 'type'];
export const UI = ['stats', 'stashes', 'stash', 'howto', 'pause', 'sound', 'replay-intro', 'restart', 'menu', 'reset-stats', 'reset-all', 'telemetry-toggle', 'shop', 'log', 'sniff', 'buy', 'reward'];
export const ENDS = ['open', 'zapped', 'quit', 'restart'];

const isObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
const num = (v) => typeof v === 'number' && Number.isFinite(v);
export const T = {
  id: (v) => (typeof v === 'string' && /^[a-z0-9]{6,20}$/.test(v) ? v : undefined),
  day: (v) => (typeof v === 'string' && /^20\d\d-[01]\d-[0-3]\d$/.test(v) ? v : undefined),
  bool: (v) => (typeof v === 'boolean' ? v : undefined),
  int: (max, min = 0) => (v) => (num(v) ? Math.round(Math.max(min, Math.min(max, v))) : undefined),
  oneOf: (list) => (v) => (list.includes(v) ? v : undefined),
  re: (re) => (v) => (typeof v === 'string' && re.test(v) ? v : undefined),
  counts: (keys, max) => (v) => (isObj(v)
    ? Object.fromEntries(keys.filter((k) => num(v[k]) && v[k] > 0).map((k) => [k, Math.round(Math.min(max, v[k]))]))
    : undefined),
  list: (len, max) => (v) => (Array.isArray(v) ? v.slice(0, len).filter(num).map((x) => Math.round(Math.max(0, Math.min(max, x)))) : undefined),
  text: (n) => (v) => (typeof v === 'string' ? v.replace(/[^\w .,:;'"()/@#?!=<>[\]{}+*-]/g, '').slice(0, n) : undefined),
};

const COMMON = {
  t: T.oneOf(['s', 'g', 'e']),
  k: T.id,                                   // the record's own random key
  pid: T.id,                                 // the player: a random id kept on their device
  v: T.re(/^v\d{1,3}(\.\d{1,3}){0,2}$/),     // game version
  d: T.day,                                  // the player's local date when the record began
};

export const FIELDS = {
  s: {
    n: T.int(1e6),                           // this player's session number (1 = first visit)
    first: T.day,                            // the player's first visit
    gap: T.int(1e4),                         // days since their previous visit
    dev: T.oneOf(['phone', 'tablet', 'desktop']),
    os: T.oneOf(['ios', 'android', 'windows', 'mac', 'linux', 'chromeos', 'other']),
    br: T.oneOf(['safari', 'chrome', 'firefox', 'edge', 'samsung', 'other']),
    inst: T.bool,                            // running from the home screen
    vw: T.int(10000), vh: T.int(10000),      // window size in CSS pixels
    lang: T.re(/^[a-z]{2,3}$/),
    ref: T.re(/^[a-z0-9.-]{1,60}$/),         // the site that linked here (host name only)
    sound: T.bool, motion: T.bool,           // sound on; prefers reduced motion
    saved: T.bool,                           // had a saved game waiting when they opened it
    open: T.int(1e6), play: T.int(1e6),      // seconds open (visible), seconds actually playing
    games: T.int(1e4), words: T.int(1e6),
    ui: T.counts(UI, 1e4),                   // buttons pressed this session
    intro: T.oneOf(['none', 'watched', 'skipped']),
    introSec: T.int(600),
    err: T.int(1e5),
  },
  g: {
    sid: T.id,                               // the session it was last played in
    mode: T.oneOf(['classic', 'action']),
    res: T.bool,                             // picked up again from a save
    sec: T.int(1e6),                         // seconds of actual play
    lvl: T.int(500), score: T.int(1e10), words: T.int(1e5),
    lens: T.counts(LEN, 1e5),                // words by length
    best: T.int(20),                         // longest word, in letters
    inv: T.int(1e5),                         // rejected tries
    input: T.counts(INPUT, 1e5),             // words by how they were made
    gems: T.counts(GEM, 1e5),                // gem tiles that appeared
    used: T.counts(GEM, 1e5),                // gem tiles spent in words
    drops: T.int(1e5),                       // sparks that appeared
    grounded: T.int(1e5),                    // sparks spent in words
    scr: T.int(1e5),                         // reshuffles
    bonus: T.int(1e4), stash: T.int(1e4), stashDone: T.int(1e4),
    lv: T.list(100, 1e6),                    // play-seconds when each level was reached (level 2 first)
    lvw: T.list(100, 1e5),                   // words made when each level was reached
    end: T.oneOf(ENDS),                      // open = still going, or closed mid-game
    sparks: T.int(50),                       // sparks on the board right now
    chain: T.int(1e4),                       // longest combo chain (words in quick succession)
    od: T.int(1e4),                          // overdrives (combo battery filled)
    hints: T.int(1e4),                       // hints Sprocket gave
  },
  e: {
    sid: T.id,
    at: T.re(/^[a-z]{2,12}\.js:\d{1,6}$/),   // where in the game's own code
    msg: T.text(140),
    n: T.int(1e5),
  },
};

// Whatever arrived, as a clean record (or null).
export function clean(raw) {
  if (!isObj(raw)) return null;
  const t = COMMON.t(raw.t);
  if (!t) return null;
  const out = {};
  for (const [f, fn] of Object.entries({ ...COMMON, ...FIELDS[t] })) {
    const v = fn(raw[f]);
    if (v !== undefined) out[f] = v;
  }
  if (!out.k || !out.pid || !out.v || !out.d) return null;
  if (t === 'g' && !out.mode) return null;
  if ((t === 'g' || t === 'e') && !out.sid) return null;
  return out;
}

// What the collector adds when it stores a record: the country (from the network, never the
// address itself), the UTC day it last changed, and when (ts, in ms).
export function cleanStored(raw) {
  const r = clean(raw);
  if (!r) return null;
  const cc = T.re(/^[A-Z]{2}$/)(raw.cc), day = T.day(raw.day), ts = T.int(1e14)(raw.ts);
  if (cc) r.cc = cc;
  if (day) r.day = day;
  r.ts = ts || 0;
  return r;
}
