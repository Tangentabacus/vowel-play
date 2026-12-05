// Core rules for Vowel Play. No DOM in here: the UI listens to events.

export const COLS = 7;
export const ROWS = 8;

// Relative frequency of letters dealt onto the board ("qu" is one tile).
const WEIGHTS = {
  e: 11.5, a: 8.6, r: 7.4, i: 7.6, o: 7.0, t: 7.0, n: 6.6, s: 7.2, l: 5.6, c: 4.4,
  u: 3.7, d: 3.6, p: 3.2, m: 3.1, h: 3.0, g: 2.6, b: 2.1, f: 1.8, y: 1.8, w: 1.4,
  k: 1.1, v: 1.0, x: 0.3, z: 0.3, j: 0.25, qu: 0.35,
};
const VOWELS = new Set(['a', 'e', 'i', 'o', 'u']);
const CAP = { x: 1, z: 1, j: 1, qu: 1, k: 2, v: 2, w: 2, y: 2, e: 5 };
const DEFAULT_CAP = 4;

export const POINTS = {
  a: 1, e: 1, i: 1, o: 1, u: 1, l: 1, n: 1, s: 1, t: 1, r: 1,
  d: 1.25, g: 1.25,
  b: 1.5, c: 1.5, m: 1.5, p: 1.5,
  f: 1.75, h: 1.75, v: 1.75, w: 1.75, y: 1.75,
  k: 2, j: 2.75, x: 2.75, qu: 3, z: 3,
};

// Gem tiles: earned by long words, multiply the word they're used in,
// and take several surges before a spark shorts them out.
export const GEMS = {
  mint:   { mult: 1.25, hp: 2, name: 'Mint',   minLen: 5 },
  amber:  { mult: 1.5,  hp: 3, name: 'Amber',  minLen: 6 },
  cobalt: { mult: 2,    hp: 4, name: 'Cobalt', minLen: 7 },
  prism:  { mult: 3,    hp: 5, name: 'Prism',  minLen: 8 },
};

const LEN_MULT = { 3: 1, 4: 1.25, 5: 1.6, 6: 2, 7: 2.5, 8: 3, 9: 3.75, 10: 4.5 };
export const lengthMult = (n) => (n <= 3 ? 1 : n <= 10 ? LEN_MULT[n] : 4.5 + (n - 10));
export const levelTarget = (lvl) => 350 + 250 * lvl;
// ---------- random spark drops ----------
// Sparks drop into a random column from the top. Rare at first, then the rate climbs and levels
// off at a plateau, so the pressure stops growing instead of ramping forever. Safety valves keep
// it pressure rather than doom: a cap on sparks at once, no new drop while one is on the bottom
// row, never two in one column, and a few spark-free opening turns. Numbers tuned by simulation
// (tools/sim-sparks.mjs).
export const SPARK = {
  grace: 3,                    // Classic: turns at the start with no drops
  rateStart: 0.10,             // Classic: chance of a drop per word at level 1 (for a 4-letter word)...
  rateMax: 0.5,                // ...climbing toward this plateau
  rateRamp: 3.5,               // levels to get ~63% of the way there
  lenFactor: { 3: 1.5, 4: 1, 5: 0.75, 6: 0.6, 7: 0.5 }, // short words attract sparks; long words still feel some
  lenFactorLong: 0.4,          // 8+ letters
  maxOnBoard: [2, 2, 3, 3, 3, 4],   // by level; the last value holds from then on
  actionStart: 18,             // Action: seconds between drops at level 1...
  actionMin: 7,                // ...easing toward this
  actionRamp: 3,
  surgeStart: 6.5,             // Action: seconds between surges at level 1...
  surgeMin: 3.4,               // ...easing toward this
  surgeRamp: 4,
  letters: 'aaaeeeeiiioou', // sparks are always vowels, so one on the bottom row can nearly always be used
};
const ease = (start, end, ramp, lvl) => end + (start - end) * Math.exp(-(lvl - 1) / ramp);
export const sparkRate = (lvl) => SPARK.rateMax - (SPARK.rateMax - SPARK.rateStart) * Math.exp(-(lvl - 1) / SPARK.rateRamp);
export const sparkCap = (lvl) => SPARK.maxOnBoard[Math.min(lvl, SPARK.maxOnBoard.length) - 1];
export const dropChance = (lvl, len) => sparkRate(lvl) * (SPARK.lenFactor[len] ?? SPARK.lenFactorLong);

export const ACTION_FUSE = 10; // seconds to use a spark on the bottom row before it zaps the robot

export function neighbors(c, r) {
  const out = [[c, r - 1], [c, r + 1]];
  for (const dc of [-1, 1]) {
    const nc = c + dc;
    if (c & 1) out.push([nc, r], [nc, r + 1]);
    else out.push([nc, r - 1], [nc, r]);
  }
  return out.filter(([x, y]) => x >= 0 && x < COLS && y >= 0 && y < ROWS);
}
export const isAdjacent = (a, b) => neighbors(a.c, a.r).some(([c, r]) => c === b.c && r === b.r);

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const shuffle = (arr) => { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; };

export class Game {
  constructor(mode, dict, hoards, hoardProgress) {
    this.mode = mode; // 'classic' | 'action'
    this.dict = dict;
    this.hoards = hoards;
    this.hoardProgress = hoardProgress; // { id: [words] } shared, persisted by UI
    this.hoardIndex = new Map();
    for (const h of hoards) for (const w of h.words) {
      if (!this.hoardIndex.has(w)) this.hoardIndex.set(w, []);
      this.hoardIndex.get(w).push(h);
    }
    this.listener = () => {};
  }

  // ---------- setup / persistence ----------
  start() {
    Object.assign(this, {
      nextId: 1, score: 0, level: 1, progress: 0, turn: 0, over: false,
      words: [], best: null, longest: '', bonusFound: 0, bonusWord: '', time: 0,
      surgeTimer: 0, spawnTimer: -6, selection: [], scrambles: 0,
    });
    this.cols = Array.from({ length: COLS }, () => Array(ROWS).fill(null));
    for (let c = 0; c < COLS; c++) for (let r = 0; r < ROWS; r++) {
      this.cols[c][r] = this.newTile();
      this.cols[c][r].enter = ROWS;
    }
    this.pickBonusWord();
    return this;
  }

  toJSON() {
    const keys = ['mode', 'nextId', 'score', 'level', 'progress', 'turn', 'over', 'words', 'best', 'longest',
      'bonusFound', 'bonusWord', 'time', 'surgeTimer', 'spawnTimer', 'spawnNext', 'scrambles'];
    const o = Object.fromEntries(keys.map((k) => [k, this[k]]));
    o.cols = this.cols.map((col) => col.map(({ id, ch, kind, hp, warned, fresh, deadline }) => ({ id, ch, kind, hp, warned, fresh, deadline })));
    return o;
  }

  load(o) {
    Object.assign(this, o);
    // saves from before the fire→electricity change
    if (o.burnTimer != null && o.surgeTimer == null) this.surgeTimer = o.burnTimer;
    for (const col of this.cols) for (const t of col) if (t.kind === 'fire') t.kind = 'spark';
    this.selection = [];
    for (const col of this.cols) for (const t of col) t.enter = ROWS;
    return this;
  }

  emit(type, data) { this.listener(type, data); }

  // ---------- board helpers ----------
  *tiles() {
    for (let c = 0; c < COLS; c++) for (let r = 0; r < ROWS; r++) {
      const t = this.cols[c][r];
      if (t) yield { t, c, r };
    }
  }
  find(id) { for (const p of this.tiles()) if (p.t.id === id) return p; return null; }
  sparks() { return [...this.tiles()].filter((p) => p.t.kind === 'spark'); }

  newTile(kind = 'normal') {
    const t = { id: this.nextId++, ch: this.dealLetter(), kind, hp: GEMS[kind]?.hp || 1 };
    return t;
  }

  dealLetter() {
    const counts = {};
    let vowels = 0, total = 0;
    for (const { t } of this.tiles()) {
      counts[t.ch] = (counts[t.ch] || 0) + 1;
      total++;
      if (VOWELS.has(t.ch)) vowels++;
    }
    const ratio = total ? vowels / total : 0.38;
    let pool = Object.entries(WEIGHTS).filter(([ch]) => (counts[ch] || 0) < (CAP[ch] ?? DEFAULT_CAP));
    if (total > 6 && ratio < 0.33 && Math.random() < 0.8) pool = pool.filter(([ch]) => VOWELS.has(ch));
    else if (total > 6 && ratio > 0.47) pool = pool.filter(([ch]) => !VOWELS.has(ch));
    if (!pool.length) pool = Object.entries(WEIGHTS);
    let roll = Math.random() * pool.reduce((s, [, w]) => s + w, 0);
    for (const [ch, w] of pool) if ((roll -= w) <= 0) return ch;
    return pool[0][0];
  }

  // ---------- selection ----------
  selectedTiles() { return this.selection.map((id) => this.find(id)).filter(Boolean); }
  currentWord() { return this.selectedTiles().map((p) => p.t.ch).join(''); }
  isValid(word = this.currentWord()) { return word.length >= 3 && this.dict.has(word); }

  scoreFor(tiles) {
    const word = tiles.map((p) => p.t.ch).join('');
    const base = tiles.reduce((s, p) => s + POINTS[p.t.ch], 0);
    const mult = tiles.reduce((m, p) => m * (GEMS[p.t.kind]?.mult || 1), 1);
    return Math.round(base * lengthMult(word.length) * mult) * 10;
  }

  // Find a path on the board spelling `str`, preferring to extend the current selection.
  findPath(str) {
    const tryFrom = (path, pos) => {
      if (pos === str.length) return path;
      const last = path.length ? this.find(path[path.length - 1]) : null;
      const cands = last
        ? neighbors(last.c, last.r).map(([c, r]) => ({ t: this.cols[c][r], c, r }))
        : [...this.tiles()];
      for (const p of cands) {
        if (!p.t || path.includes(p.t.id)) continue;
        if (str.startsWith(p.t.ch, pos)) {
          const res = tryFrom([...path, p.t.id], pos + p.t.ch.length);
          if (res) return res;
        }
      }
      return null;
    };
    const cur = this.currentWord();
    if (cur && str.startsWith(cur)) {
      const ext = tryFrom([...this.selection], cur.length);
      if (ext) return ext;
    }
    return tryFrom([], 0);
  }

  // ---------- turn flow ----------
  submit() {
    if (this.over) return null;
    const tiles = this.selectedTiles();
    const word = tiles.map((p) => p.t.ch).join('');
    if (!this.isValid(word)) { this.emit('invalid', word); return null; }

    let points = this.scoreFor(tiles);
    const result = { word, points, base: points, extras: [], gems: tiles.filter((p) => GEMS[p.t.kind]).map((p) => p.t.kind) };

    // Bonus word
    if (word === this.bonusWord) {
      this.bonusFound++;
      const bonus = 300 * this.bonusFound;
      points += bonus;
      result.extras.push({ label: `Bonus word ×${this.bonusFound}`, points: bonus });
      result.bonusWord = true;
    }

    // Stashes (themed collections, persist across games)
    for (const h of this.hoardIndex.get(word) || []) {
      const found = this.hoardProgress[h.id] || (this.hoardProgress[h.id] = []);
      if (found.includes(word)) continue;
      const firstFind = found.length === 0;
      found.push(word);
      points += 50;
      result.extras.push({ label: `${h.icon} ${h.name}`, points: 50 });
      if (firstFind) this.emit('stashUnlocked', h);
      if (found.length === h.words.length) {
        points += 2000;
        result.extras.push({ label: `${h.name} complete!`, points: 2000 });
        this.emit('stashComplete', h);
      }
    }

    result.points = points;
    this.score += points;
    this.words.push({ word, points });
    if (!this.best || points > this.best.points) this.best = { word, points };
    if (word.length > this.longest.length) this.longest = word;

    // Rewards and hazards that arrive with the refill
    const incoming = [];
    const n = word.length;
    let upgrade = null;
    if (n >= GEMS.prism.minLen) upgrade = 'prism';
    else if (n >= GEMS.cobalt.minLen) upgrade = 'cobalt';
    else if (n >= GEMS.amber.minLen) upgrade = 'amber';
    else if (n >= GEMS.mint.minLen) incoming.push('mint');
    if (result.bonusWord) upgrade = upgrade === 'prism' ? 'prism' : upgrade === 'cobalt' ? 'prism' : 'cobalt';

    this.turn++;
    const drop = this.mode === 'classic' && this.turn > SPARK.grace && Math.random() < dropChance(this.level, n);

    const removed = new Set(this.selection);
    this.selection = [];
    this.collapse(removed, incoming);
    if (upgrade) this.upgradeRandom(upgrade);
    if (drop) this.dropSpark();

    result.levelUp = this.addProgress(points);
    // The UI can ask to run the surge a beat later so the word clears first.
    if (this.mode === 'classic') { if (this.deferEndTurn) this.pendingEndTurn = true; else this.endTurn(); }
    this.emit('word', result);
    return result;
  }

  // Points from outside a word (the combo battery's overdrive). Counts toward the level too.
  addBonus(points) {
    if (this.over || !(points > 0)) return false;
    this.score += points;
    return this.addProgress(points);
  }

  addProgress(points) {
    this.progress += points;
    let leveled = false;
    while (this.progress >= levelTarget(this.level)) {
      this.progress -= levelTarget(this.level);
      this.level++;
      leveled = true;
    }
    if (leveled) { this.pickBonusWord(); this.emit('levelUp', this.level); }
    return leveled;
  }

  pickBonusWord() {
    const range = this.level <= 2 ? [5, 5] : this.level <= 5 ? [5, 6] : [6, 8];
    const pool = this.dict.common.filter((w) => w.length >= range[0] && w.length <= range[1] && !/q/.test(w) && w !== this.bonusWord);
    this.bonusWord = pick(pool) || 'vowel';
  }

  // Remove tiles, let columns fall, deal fresh tiles in from the top.
  collapse(removed, incoming = []) {
    const fresh = [];
    for (let c = 0; c < COLS; c++) {
      const kept = this.cols[c].filter((t) => !removed.has(t.id));
      const k = ROWS - kept.length;
      this.cols[c] = [...Array(k).fill(null), ...kept];
      for (let r = 0; r < k; r++) {
        const t = this.newTile();
        t.enter = k;
        this.cols[c][r] = t;
        fresh.push(t);
      }
    }
    shuffle(fresh);
    for (const kind of incoming) {
      const t = fresh.pop();
      if (!t) break;
      t.kind = kind;
      t.hp = GEMS[kind]?.hp || 1;
      if (kind === 'spark') { t.fresh = true; this.emit('sparkSpawn', t); }
    }
  }

  // Room for another spark? Not past the cap, and not while one is already on the bottom row.
  canDrop() {
    const sparks = this.sparks();
    return sparks.length < sparkCap(this.level) && !sparks.some((p) => p.t.warned);
  }

  // A spark drops into a random column that doesn't already have one, knocking out its top tile.
  dropSpark() {
    if (!this.canDrop()) return null;
    const taken = new Set(this.sparks().map((p) => p.c));
    const open = [...Array(COLS).keys()].filter((c) => !taken.has(c) && !this.selection.includes(this.cols[c][0].id));
    const plain = open.filter((c) => this.cols[c][0].kind === 'normal');
    const c = pick(plain.length ? plain : open);
    if (c == null) return null;
    const t = this.newTile('spark');
    if (SPARK.letters) t.ch = pick([...SPARK.letters]);
    t.fresh = true;  // it lands this turn and starts surging next turn
    t.enter = 1;
    t.drop = true;   // the UI plays a drop-in for it
    this.cols[c][0] = t;
    this.emit('sparkSpawn', t);
    return t;
  }

  upgradeRandom(kind) {
    const cands = [...this.tiles()].filter((p) => p.t.kind === 'normal');
    const p = pick(cands);
    if (!p) return;
    p.t.kind = kind;
    p.t.hp = GEMS[kind].hp;
    p.t.flash = true;
    this.emit('gem', { kind, tile: p.t });
  }

  // Classic: a spark that sat on the bottom row through a whole turn zaps the robot: game over.
  endTurn() {
    if (this.sparks().some((p) => p.t.warned)) return this.gameOver('zap');
    this.surge();
    for (const p of this.sparks()) if (p.r === ROWS - 1) p.t.warned = true;
  }

  // Every spark shorts out the tile beneath it and sinks a row (gems take several surges).
  surge() {
    const sparks = this.sparks().filter((p) => !p.t.fresh).sort((a, b) => b.r - a.r);
    const fried = [];
    const hits = []; // { victim, spark, c, r, kill } for the UI to animate
    // One emergency at a time: only one spark may sit on the bottom row; others hold a row above.
    let floorTaken = this.sparks().some((p) => p.r === ROWS - 1);
    for (const { t } of sparks) {
      const p = this.find(t.id);
      if (!p || p.r === ROWS - 1) continue;
      if (p.r === ROWS - 2) { if (floorTaken) continue; floorTaken = true; }
      const below = this.cols[p.c][p.r + 1];
      if (below.kind === 'spark') continue;
      if (below.hp > 1) { below.hp--; below.jolt = true; hits.push({ victim: below.id, spark: t.id, c: p.c, r: p.r + 1, kill: false }); continue; }
      const col = this.cols[p.c];
      col.splice(p.r + 1, 1);
      const nt = this.newTile();
      nt.enter = 1;
      col.unshift(nt);
      if (this.selection.includes(below.id)) this.selection = this.selection.slice(0, this.selection.indexOf(below.id));
      fried.push(below.id);
      hits.push({ victim: below.id, spark: t.id, c: p.c, r: p.r + 1, kill: true });
    }
    for (const p of this.sparks()) p.t.fresh = false;
    if (hits.length) this.emit('fry', hits);
    return fried;
  }

  // The robot reshuffles the board: all-new letters, but sparks rush in.
  scramble() {
    if (this.over) return;
    this.selection = [];
    this.scrambles++;
    const all = [...this.tiles()].filter((p) => p.t.kind !== 'spark');
    for (const p of all) this.cols[p.c][p.r] = null;
    for (const p of shuffle(all)) { p.t.ch = this.dealLetter(); this.cols[p.c][p.r] = p.t; }
    // still a real cost, but never more than one past the usual cap
    const room = sparkCap(this.level) + 1 - this.sparks().length;
    const count = Math.max(1, Math.min(4, 1 + Math.floor(this.level / 3), room));
    const top = shuffle([...this.tiles()].filter((p) => p.t.kind === 'normal' && p.r <= 2));
    for (const p of top.slice(0, count)) { p.t.kind = 'spark'; p.t.fresh = true; if (SPARK.letters) p.t.ch = pick([...SPARK.letters]); }
    this.emit('scramble', count);
    if (this.mode === 'classic') { this.turn++; this.endTurn(); }
  }

  // Action mode clock.
  get surgeInterval() { return ease(SPARK.surgeStart, SPARK.surgeMin, SPARK.surgeRamp, this.level); }
  get spawnInterval() { return ease(SPARK.actionStart, SPARK.actionMin, SPARK.actionRamp, this.level); }

  tick(dt) {
    if (this.over || this.mode !== 'action') return;
    this.time += dt;
    this.surgeTimer += dt;
    this.spawnTimer += dt;
    let changed = false;
    if (this.surgeTimer >= this.surgeInterval) {
      this.surgeTimer = 0;
      this.surge();
      changed = true;
    }
    // drops come at slightly random intervals (±30%) so they can't be timed
    if (this.spawnNext == null) this.spawnNext = this.spawnInterval * (0.7 + Math.random() * 0.6);
    if (this.spawnTimer >= this.spawnNext) {
      if (this.dropSpark()) {
        this.spawnTimer = 0;
        this.spawnNext = this.spawnInterval * (0.7 + Math.random() * 0.6);
        changed = true;
      } else this.spawnTimer = this.spawnNext - 1; // no room right now: look again in a second
    }
    for (const p of this.sparks()) {
      if (p.r === ROWS - 1) {
        if (p.t.deadline == null) { p.t.deadline = this.time + ACTION_FUSE; p.t.warned = true; changed = true; }
        if (this.time >= p.t.deadline) { this.gameOver('zap'); return true; }
      }
    }
    return changed;
  }

  gameOver(reason) {
    if (this.over) return;
    this.over = true;
    this.selection = [];
    this.emit('gameOver', reason);
  }

  // Best word left on the board (shown on the game-over screen).
  bestOnBoard(maxLen = 12) {
    let best = null;
    const visit = (p, path, str) => {
      if (str.length >= 3 && this.dict.has(str)) {
        const tiles = path.map((id) => this.find(id));
        const pts = this.scoreFor(tiles);
        if (!best || pts > best.points) best = { word: str, points: pts };
      }
      if (str.length >= maxLen || !this.dict.hasPrefix(str)) return;
      for (const [c, r] of neighbors(p.c, p.r)) {
        const t = this.cols[c][r];
        if (!path.includes(t.id)) visit({ c, r }, [...path, t.id], str + t.ch);
      }
    };
    for (const p of this.tiles()) visit(p, [p.t.id], p.t.ch);
    return best;
  }
}
