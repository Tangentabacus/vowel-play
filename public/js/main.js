import { Game, ROWS, POINTS, GEMS, levelTarget, isAdjacent } from './game.js';
import { Dictionary } from './dict.js';
import { store, freshStats } from './store.js';
import { Sfx } from './audio.js';
import { QUIPS } from './quips.js';
import { Robot } from './robot.js';
import { Journal, reportRepo } from './journal.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const fmt = (n) => n.toLocaleString();
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const showCh = (ch) => (ch === 'qu' ? 'Qu' : ch.toUpperCase());
// Each level nudges the palette a little: the hue drifts gently within the
// purple-blue family (11° per level) and the
// background glows move.
function setLevelLook(level) {
  const k = level - 1;
  const root = document.documentElement.style;
  const t = (k * 11 + 40) % 160;              // zigzag 225° (blue) ↔ 305° (violet), 11° per level
  root.setProperty('--hue', String(225 + (t < 80 ? t : 160 - t)));
  root.setProperty('--bx', (68 + 22 * Math.sin(k * 1.3)).toFixed(1) + '%');
  root.setProperty('--by', (12 + 14 * Math.cos(k * 0.9)).toFixed(1) + '%');
}

// A quiet level-up flourish behind the board: light waves roll out from the
// board, a band of light sweeps up the dot grid, and the new level number
// glows faintly in the background.
function levelUpBg(level) {
  setLevelLook(level);
  const bg = $('#bg');
  const r = board.getBoundingClientRect();
  bg.style.setProperty('--px', (r.left + r.width / 2) + 'px');
  bg.style.setProperty('--py', (r.top + r.height / 2) + 'px');
  $('.bg-level', bg).textContent = level;
  bg.classList.remove('levelup'); void bg.offsetWidth; bg.classList.add('levelup');
  clearTimeout(levelUpBg.t);
  levelUpBg.t = setTimeout(() => bg.classList.remove('levelup'), 2600);
}

// ---------- persistent state ----------
const sfx = new Sfx();
const settings = store.get('settings', { sound: true });
const journal = new Journal(settings);
journal.sessionStart();
let inputMode = 'tap'; // how the current word is being built: tap, drag or type
sfx.enabled = settings.sound;
document.body.classList.toggle('muted', !settings.sound);

function loadStats() {
  const s = store.get('stats', {});
  const base = freshStats();
  for (const k of Object.keys(base)) {
    if (base[k] && typeof base[k] === 'object' && !Array.isArray(base[k])) base[k] = { ...base[k], ...(s[k] || {}) };
    else if (k in s) base[k] = s[k];
  }
  if (s.embersCleared && !s.sparksGrounded) base.sparksGrounded = s.embersCleared;
  return base;
}
const stats = loadStats();
const hoardProgress = store.get('hoards', {});
let hoards = [];

const dict = new Dictionary();
const ready = Promise.all([
  dict.load(),
  fetch('data/hoards.json').then((r) => r.json()).then((h) => { hoards = h; }),
]).then(() => {
  $('#dictStatus').textContent = `${fmt(dict.list.length)} words ready`;
  if (dict.meta) $('#dictMeta').textContent = `${fmt(dict.meta.words)} words · updated ${dict.meta.built}`;
}).catch((err) => {
  console.error(err);
  $('#dictStatus').textContent = 'Could not load the dictionary. Check your connection and reload.';
});

// ---------- DOM ----------
const board = $('#board');
const pathLine = $('#pathLine');
const tileEls = new Map();
let S = 34;
let game = null;
let friedIds = new Set();
let pendingFry = []; // surge hits waiting for the next render to animate
let busy = false;     // true while the end-of-turn surge plays (Classic)
const FRY_HOLD = 430; // ms the spark waits before dropping into the gap
let drag = null;
let lastKey = '';
let paused = false;
let streak = 0;
let lastHot = 0;
let shortStreak = 0;
const lastPointer = { x: 0, y: 0, t: -1e9 };
let bubbleTimer = 0;
let lastSave = 0;
let lastFuseSecond = -1;


function show(id) {
  $$('.screen').forEach((s) => s.classList.toggle('active', s.id === id));
  if (id === 'menu') refreshMenu();
}

function refreshMenu() {
  for (const mode of ['classic', 'action']) {
    $(`[data-action="continue-${mode}"]`).hidden = !store.get('save.' + mode, null);
  }
  setLevelLook(1);
}

// ---------- board geometry ----------
const pos = (c, r) => [c * 1.5 * S, (r + (c & 1 ? 0.5 : 0)) * 1.732 * S];
const center = (c, r) => { const [x, y] = pos(c, r); return [x + S, y + 0.866 * S]; };

function layout() {
  if (!game) return;
  const wrap = $('#boardWrap');
  const W = wrap.clientWidth - 6, H = wrap.clientHeight - 6;
  S = Math.max(16, Math.min(W / 11, H / (ROWS * 1.732 + 0.866), 46));
  document.documentElement.style.setProperty('--s', S + 'px');
  board.style.width = 11 * S + 'px';
  board.style.height = (ROWS * 1.732 + 0.866) * S + 'px';
  board.style.clipPath = `inset(-${S * 0.3}px -${S}px -${S * 1.2}px -${S}px)`;
  for (const el of tileEls.values()) el.classList.add('no-anim');
  render();
  requestAnimationFrame(() => { for (const el of tileEls.values()) el.classList.remove('no-anim'); });
}

// ---------- rendering ----------
function makeTileEl(t) {
  const el = document.createElement('div');
  el.dataset.id = t.id;
  el.innerHTML = '<div class="hex"><span class="ch"></span><span class="pt"></span><span class="badge"></span></div>';
  el._fx = new Set();
  return el;
}

function addFx(el, cls, ms) {
  el._fx.add(cls);
  el.classList.add(cls);
  setTimeout(() => { el._fx.delete(cls); el.classList.remove(cls); }, ms);
}

function paintTile(el, t, sel) {
  const cls = ['tile', 'k-' + t.kind];
  if (sel) cls.push('sel');
  if (t.warned) cls.push('warned');
  for (const f of el._fx) cls.push(f);
  if (el.classList.contains('no-anim')) cls.push('no-anim');
  const name = cls.join(' ');
  if (el.className !== name) el.className = name;
  const ch = el.querySelector('.ch');
  const text = showCh(t.ch);
  if (ch.textContent !== text) { ch.textContent = text; ch.classList.toggle('qu', t.ch === 'qu'); }
  const pts = Math.round(POINTS[t.ch]);
  el.querySelector('.pt').textContent = pts > 1 ? pts : '';
  // gem durability pips (only once damaged)
  let hp = el.querySelector('.hp');
  const max = GEMS[t.kind]?.hp;
  if (max && t.hp < max) {
    if (!hp) { hp = document.createElement('div'); hp.className = 'hp'; el.querySelector('.hex').append(hp); }
    hp.innerHTML = '<i></i>'.repeat(t.hp);
  } else if (hp) hp.remove();
  // action-mode fuse
  let fuse = el.querySelector('.fuse');
  if (game.mode === 'action' && t.kind === 'spark' && t.deadline != null) {
    if (!fuse) { fuse = document.createElement('div'); fuse.className = 'fuse'; el.append(fuse); }
    fuse.textContent = Math.max(0, Math.ceil(t.deadline - game.time));
  } else if (fuse) fuse.remove();
}

function render() {
  if (!game) return;
  const seen = new Set();
  const sel = new Set(game.selection);
  const hits = pendingFry; pendingFry = [];
  const holdCols = new Map(); // column -> lowest blown-out row
  for (const h of hits) if (h.kill) { friedIds.add(h.victim); holdCols.set(h.c, Math.max(holdCols.get(h.c) ?? -1, h.r)); }
  for (const { t, c, r } of game.tiles()) {
    seen.add(t.id);
    let el = tileEls.get(t.id);
    const [x, y] = pos(c, r);
    if (!el) {
      el = makeTileEl(t);
      tileEls.set(t.id, el);
      board.append(el);
      const [sx, sy] = pos(c, r - (t.drop ? 3.5 : (t.enter || 0) + 0.3)); // dropped sparks fall from higher up
      el.className = 'tile no-anim';
      el.style.transform = `translate(${sx}px, ${sy}px)`;
      el.getBoundingClientRect();
      el.classList.remove('no-anim');
      el.style.transitionDuration = t.drop ? '.55s' : t.enter ? `${0.24 + Math.min(t.enter, 8) * 0.025}s` : '';
      if (t.drop) { delete t.drop; addFx(el, 'dropin', 1100); setTimeout(() => { el.style.transitionDuration = ''; }, 600); }
    }
    delete t.enter;
    if (holdCols.has(c) && r <= holdCols.get(c)) {
      el.style.transitionDelay = FRY_HOLD + 'ms';
      clearTimeout(el._holdT);
      el._holdT = setTimeout(() => { el.style.transitionDelay = ''; }, FRY_HOLD + 450);
    }
    if (t.jolt) { delete t.jolt; addFx(el, 'jolt', 520); }
    if (t.flash) { delete t.flash; addFx(el, 'flash', 750); }
    el.style.transform = `translate(${x}px, ${y}px)`;
    paintTile(el, t, sel.has(t.id));
  }
  for (const [id, el] of tileEls) {
    if (seen.has(id)) continue;
    tileEls.delete(id);
    const fried = friedIds.has(id);
    el.className = el.className.replace(/\bsel\b/, '') + (fried ? ' fried' : ' gone');
    setTimeout(() => el.remove(), fried ? 760 : 520);
  }
  friedIds.clear();
  for (const h of hits) surgeFx(h);
  drawPath();
  updateWord();
  updateDanger();
}

function drawPath() {
  const pts = game.selectedTiles().map(({ c, r }) => center(c, r).join(','));
  pathLine.setAttribute('points', pts.length > 1 ? pts.join(' ') : '');
}

function updateWord() {
  const word = game.currentWord();
  const valid = game.isValid(word);
  const bar = $('#wordBar');
  bar.classList.toggle('valid', valid);
  board.classList.toggle('valid', valid);
  const hot = game.over ? [] : game.sparks().filter((p) => p.t.warned);
  bar.classList.toggle('danger', hot.length > 0);
  const hint = !hot.length ? 'Tap, drag, or type letters'
    : game.mode === 'classic' ? '⚡ Spark on the bottom! Use it now'
    : `⚡ Spark on the bottom! ${Math.max(0, Math.ceil(Math.min(...hot.map((p) => p.t.deadline ?? game.time + 10)) - game.time))}s to use it`;
  $('#word').innerHTML = word ? esc(word) : `<span class="hint">${hint}</span>`;
  $('#wordScore').textContent = valid ? '+' + fmt(game.scoreFor(game.selectedTiles())) : '';
  $('#submitBtn').disabled = !valid;
}

function updateHUD() {
  $('#score').textContent = fmt(game.score);
  $('#level').textContent = game.level;
  const target = levelTarget(game.level);
  $('#levelBar').style.width = Math.min(100, (game.progress / target) * 100) + '%';
  $('#levelNext').textContent = `${fmt(game.progress)} / ${fmt(target)}`;
  $('#bonusWord').textContent = game.bonusWord;
  $('#bonusInfo').textContent = game.bonusFound ? `Found ${game.bonusFound} · next worth ${fmt(300 * (game.bonusFound + 1))}` : 'Spell it for big points';
  $('#bestWord').innerHTML = game.best ? `${esc(game.best.word)}<small>${fmt(game.best.points)}</small>` : '—';
  $('#recent').innerHTML = game.words.slice(-7).reverse().map((w) => `<li><span>${esc(w.word)}</span><span>${fmt(w.points)}</span></li>`).join('');
  $('#modeLabel').textContent = intro ? 'Intro' : game.mode === 'classic' ? 'Classic' : 'Action';
  setLevelLook(game.level);
}

function updateDanger() {
  const hot = game.sparks().filter((p) => p.t.warned);
  board.classList.toggle('danger', hot.length > 0);
  if (hot.length > lastHot && !game.over) { say('danger'); sfx.alarm(); }
  lastHot = hot.length;
  baseMood();
}

// ---------- robot mascot ----------
function tileScreenPoint(p) { const [x, y] = screenCenter(p.c, p.r); return { x, y }; }

// What Sprocket should be looking at right now.
function gameFocus() {
  if (!game || !$('#game').classList.contains('active')) return null;
  const sel = game.selection;
  if (sel.length) { const p = game.find(sel[sel.length - 1]); if (p) return tileScreenPoint(p); }
  const hot = game.sparks().find((p) => p.t.warned);
  if (hot) return tileScreenPoint(hot);
  if (performance.now() - lastPointer.t < 1500) return lastPointer;
  return null;
}
// Somewhere interesting to glance at when nothing's happening: sparks first.
function randomBoardPoint() {
  if (!game || !$('#game').classList.contains('active')) return null;
  const sparks = game.sparks();
  const p = sparks.length && Math.random() < 0.6 ? pick(sparks) : pick([...game.tiles()]);
  return p ? tileScreenPoint(p) : null;
}

const bot = new Robot($('.game-mascot'), {
  getFocus: gameFocus,
  getWanderPoint: randomBoardPoint,
  onBored: (lvl) => { if (canPlay()) say(lvl === 2 ? 'sleep' : 'bored'); },
  onWake: () => { if (canPlay()) say('wake'); },
});
const menuBot = new Robot($('.menu-mascot'), {
  allowBored: false,
  getFocus: () => (performance.now() - lastPointer.t < 2500 ? lastPointer : null),
});

function baseMood() {
  if (!game) return;
  let m = 'idle';
  if (game.over) m = 'sad';
  else if (game.sparks().some((p) => p.t.warned)) m = 'panic';
  else {
    const w = game.currentWord();
    if (w.length >= 6 && game.isValid(w)) m = 'excited';
    else if (w.length >= 5) m = 'focus';
    else if (bot.hype >= 75) m = 'pumped';
    else if (bot.hype <= 18) m = 'meh';
  }
  bot.setBase(m);
}
function mood(m, ms = 1200) { bot.react(m, ms); }
function say(kind, text) {
  const b = $('#bubble');
  b.textContent = text || pick(QUIPS[kind]);
  b.classList.remove('pop', 'show'); void b.offsetWidth; b.classList.add('pop', 'show');
  clearTimeout(bubbleTimer);
  bubbleTimer = setTimeout(() => b.classList.remove('show'), 3000);
}

// ---------- fx ----------
function toast(text, cls = '') {
  const t = document.createElement('div');
  t.className = 'toast ' + cls;
  t.textContent = text;
  $('#toasts').append(t);
  setTimeout(() => t.remove(), 2900);
}
function floatText(text, x, y, color) {
  const f = document.createElement('div');
  f.className = 'float';
  f.textContent = text;
  f.style.left = x + 'px'; f.style.top = y + 'px';
  if (color) f.style.color = color;
  $('#fx').append(f);
  setTimeout(() => f.remove(), 1000);
}
function sparks(x, y, color, n = 7) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  for (let i = 0; i < n; i++) {
    const s = document.createElement('div');
    s.className = 'spark';
    const a = Math.random() * Math.PI * 2, d = 25 + Math.random() * 45;
    s.style.cssText = `left:${x}px;top:${y}px;background:${color};--dx:${Math.cos(a) * d}px;--dy:${Math.sin(a) * d}px`;
    $('#fx').append(s);
    setTimeout(() => s.remove(), 750);
  }
}
const KIND_COLOR = { normal: '#ffe9b8', mint: '#7fe0a8', amber: '#ffc94a', cobalt: '#6f9bff', prism: '#ff9ad5', spark: '#ffe45c' };

function screenCenter(c, r) {
  const rect = board.getBoundingClientRect();
  const [x, y] = center(c, r);
  return [rect.left + x, rect.top + y];
}

// ---------- game lifecycle ----------
async function startGame(mode, resume) {
  await ready;
  if (!dict.list) return;
  if (!resume && !settings.introSeen) await runIntro();
  for (const el of tileEls.values()) el.remove();
  tileEls.clear();
  game = new Game(mode, dict, hoards, hoardProgress);
  const saved = resume ? store.get('save.' + mode, null) : null;
  if (saved) game.load(saved); else { game.start(); store.del('save.' + mode); }
  journal.track(saved ? 'resume' : 'start', { mode });
  game.listener = onGameEvent;
  if (!stats.firstPlayed) stats.firstPlayed = new Date().toISOString().slice(0, 10);
  closeOverlay();
  show('game');
  bot.setHype(35);
  streak = 0; shortStreak = 0;
  bot.poke();
  bot.react('wave', 1500);
  if (!saved && Date.now() - (window.__introEnd || 0) < 2500) { /* keep the skip line up */ }
  else say('start', saved ? 'Welcome back! Right where you left it.' : undefined);
  updateHUD();
  requestAnimationFrame(layout);
  paused = false;
  if (mode === 'action' && saved) openPause();
  save();
}

function save() {
  if (intro) return;
  if (game && !game.over) store.set('save.' + game.mode, game.toJSON());
  store.set('stats', stats);
  store.set('hoards', hoardProgress);
  lastSave = performance.now();
}

// ---------- first-play intro: a short scripted demo, tap anywhere to skip ----------
// Board cells used by the script (col, row). Word 1 sits in the top rows and word 2 in
// the bottom-left, so removing word 1 never moves word 2. The spark sinks down column 5
// and lands between Z and P, so the last word is Z-A-P.
const INTRO_WORDS = {
  word:   { text: 'word',   cells: [[1, 0], [2, 0], [3, 0], [3, 1]] },
  planet: { text: 'planet', cells: [[0, 5], [0, 6], [1, 6], [2, 6], [3, 6], [3, 7]] },
};
let intro = null;
const SKIPPED = Symbol('skipped');

function introWait(ms) {
  return new Promise((resolve, reject) => {
    if (intro.skipped) return reject(SKIPPED);
    const t = setTimeout(() => { intro.waiters.delete(done); intro.skipped ? reject(SKIPPED) : resolve(); }, ms);
    const done = () => { clearTimeout(t); reject(SKIPPED); };
    intro.waiters.add(done);
  });
}

function finger() {
  let f = $('#fx .tut-finger');
  if (!f) { f = document.createElement('div'); f.className = 'tut-finger'; $('#fx').append(f); }
  return f;
}
async function moveFinger(pt, ms = 300) {
  const f = finger();
  f.style.transitionDuration = ms + 'ms';
  f.style.transform = `translate(${pt.x}px, ${pt.y}px)`;
  f.classList.add('show');
  await introWait(ms);
}
async function tapFinger() {
  const f = finger();
  f.classList.remove('tap'); void f.offsetWidth; f.classList.add('tap');
  await introWait(90);
}

// Trace a word on the board with the pointer, like a player would.
async function traceWord(ids, step = 300, beforeSend) {
  game.selection = [];
  for (const id of ids) {
    const p = game.find(id);
    await moveFinger(tileScreenPoint(p), step);
    await tapFinger();
    game.selection.push(id);
    sfx.select(game.selection.length);
    render();
  }
  if (beforeSend) beforeSend();
  await introWait(beforeSend ? 800 : 300);
  const last = game.find(ids[ids.length - 1]);
  await moveFinger(tileScreenPoint(last), 120);
  await tapFinger();
  const tiles = game.selectedTiles();
  const spots = tiles.map((q) => ({ xy: screenCenter(q.c, q.r), kind: q.t.kind }));
  const res = game.submit();
  sfx.word(res.word.length);
  for (const sp of spots) sparks(sp.xy[0], sp.xy[1], KIND_COLOR[sp.kind], 7);
  const wb = $('#wordBar').getBoundingClientRect();
  floatText('+' + fmt(res.points), wb.left + wb.width / 2, wb.top + wb.height / 2);
  render();
  updateHUD();
  return res;
}

function introBoard() {
  game = new Game('classic', dict, hoards, {}); // throwaway stash progress: the intro never counts
  game.start();
  const put = (c, r, ch) => { game.cols[c][r].ch = ch; };
  for (const w of Object.values(INTRO_WORDS)) w.cells.forEach(([c, r], i) => put(c, r, w.text[i]));
  put(4, 7, 'z'); put(6, 7, 'p');
  const ids = (w) => w.cells.map(([c, r]) => game.cols[c][r].id);
  return { word: ids(INTRO_WORDS.word), planet: ids(INTRO_WORDS.planet), z: game.cols[4][7].id, p: game.cols[6][7].id };
}

function glow(el, on = true) { if (el) el.classList.toggle('tut-glow', on); }

async function introScript(ids) {
  say(undefined, "Hi, I'm Sprocket! Here's the quick version.");
  bot.react('wave', 1600);
  await introWait(1500);

  // 1. spelling
  say(undefined, 'Link touching letters to spell a word…');
  await introWait(500);
  await traceWord(ids.word, 260, () => say(undefined, '…then tap the last letter again to send it.'));
  bot.react('happy', 1200);
  await introWait(900);

  // 2. gems
  say(undefined, 'Longer words earn gem tiles. Gems multiply your score!');
  await traceWord(ids.planet, 190);
  // keep the new gem out of the spark's path in column 5
  let gem = [...game.tiles()].find((q) => q.t.kind !== 'normal' && q.t.kind !== 'spark');
  if (gem && gem.c === 5) {
    const kind = gem.t.kind; gem.t.kind = 'normal'; gem.t.hp = 1;
    const alt = [...game.tiles()].find((q) => q.c <= 3 && q.t.kind === 'normal');
    alt.t.kind = kind; alt.t.hp = GEMS[kind].hp; alt.t.flash = true; gem = alt;
  }
  render();
  if (gem) { const el = tileEls.get(gem.t.id); glow(el); bot.glance(tileScreenPoint(gem), 2200); sfx.gem(); }
  bot.react('impressed', 1600);
  await introWait(1700);
  if (gem) glow(tileEls.get(gem.t.id), false);

  // 3. sparks
  const sp = game.cols[5][4];
  sp.kind = 'spark'; sp.ch = 'a'; sp.fresh = false; sp.flash = true;
  render();
  sfx.spark();
  bot.react('alarm', 900);
  bot.glance(tileScreenPoint(game.find(sp.id)), 4000);
  say(undefined, 'Uh oh, a spark! Each turn it shorts out the tile below it and sinks.');
  for (let i = 0; i < 3; i++) {
    await introWait(950);
    game.surge();
    render();
    bot.glance(tileScreenPoint(game.find(sp.id)), 1200);
  }
  sp.warned = true;
  render();
  say(undefined, "If one reaches the bottom and you don't use it… it zaps me!");
  await introWait(2000);

  // 4. ground it
  say(undefined, 'Use the spark in a word to ground it.');
  await traceWord([ids.z, sp.id, ids.p], 240);
  bot.react('happy', 1400);
  say(undefined, 'Phew. Grounded!');
  await introWait(1000);

  // 5. reshuffle
  const mascot = $('.game-mascot');
  glow(mascot);
  await moveFinger((() => { const r = mascot.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height * 0.55 }; })(), 450);
  bot.react('wave', 1600);
  say(undefined, 'Stuck? Tap me to reshuffle the letters. Sparks rush in, though!');
  await introWait(2000);
  glow(mascot, false);

  say(undefined, "That's it! Go long, and keep the sparks off the floor.");
  bot.react('happy', 1400);
  finger().classList.remove('show');
  await introWait(1300);
}

// Drop the demo board out of view before the real game falls in.
async function clearIntroBoard() {
  const h = board.getBoundingClientRect().height;
  for (const [id, el] of tileEls) {
    const p = game.find(+id);
    el.classList.add('drop');
    el.style.transitionDelay = `${(p ? p.c * 35 + (7 - p.r) * 12 : 0)}ms`;
    el.style.transform += ` translateY(${h + 80}px)`;
  }
  pathLine.setAttribute('points', '');
  await new Promise((r) => setTimeout(r, 700));
  for (const el of tileEls.values()) el.remove();
  tileEls.clear();
}

function onIntroSkip(e) {
  if (!intro || intro.skipped) return;
  if (e.type === 'keydown' && ['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return;
  e.preventDefault();
  e.stopPropagation();
  intro.skipped = true;
  for (const w of intro.waiters) w();
  intro.waiters.clear();
}

async function runIntro() {
  intro = { skipped: false, waiters: new Set() };
  closeOverlay();
  show('game');
  for (const el of tileEls.values()) el.remove();
  tileEls.clear();
  const ids = introBoard();
  game.listener = (type, data) => { if (type === 'fry') { pendingFry.push(...data); sfx.fry(); } };
  bot.setHype(35); bot.poke();
  $('#modeLabel').textContent = 'Intro';
  const pill = document.createElement('div');
  pill.className = 'tut-pill';
  pill.textContent = 'Intro · tap anywhere to skip';
  document.body.append(pill);
  document.body.classList.add('intro');
  updateHUD();
  $('#modeLabel').textContent = 'Intro';
  requestAnimationFrame(layout);
  ['pointerdown', 'keydown'].forEach((t) => window.addEventListener(t, onIntroSkip, { capture: true }));
  try {
    await introWait(600);
    await introScript(ids);
  } catch (err) {
    if (err !== SKIPPED) console.error(err);
  }
  ['pointerdown', 'keydown'].forEach((t) => window.removeEventListener(t, onIntroSkip, { capture: true }));
  const skipped = intro.skipped;
  intro = null; // stays null from here: the outro must not be cancellable
  pill.classList.add('out');
  finger().classList.remove('show');
  $$('.tut-glow').forEach((el) => el.classList.remove('tut-glow'));
  if (skipped) {
    game.selection = [];
    render();
    say(undefined, 'Oh, not your first time? Let me skip ahead!');
    bot.react('wave', 1500);
    sfx.levelUp();
    await new Promise((r) => setTimeout(r, 650));
  }
  intro = { skipped: false, waiters: new Set(), outro: true }; // block input + saving during the drop
  await clearIntroBoard();
  intro = null;
  setTimeout(() => pill.remove(), 400);
  document.body.classList.remove('intro');
  settings.introSeen = true;
  store.set('settings', settings);
  window.__introEnd = skipped ? Date.now() : 0;
  journal.track('intro', { how: skipped ? 'skipped' : 'watched' });
  game = null;
  return skipped;
}

function canPlay() { return !intro && !busy && game && !game.over && $('#overlay').hidden && $('#game').classList.contains('active'); }

function submit() {
  if (!canPlay()) return;
  const tiles = game.selectedTiles();
  if (!tiles.length) return;
  const spots = tiles.map((p) => ({ xy: screenCenter(p.c, p.r), kind: p.t.kind }));
  const sparksUsed = tiles.filter((p) => p.t.kind === 'spark').length;
  const res = game.submit();
  if (!res) {
    sfx.invalid();
    const bar = $('#wordBar');
    bar.classList.remove('shake'); void bar.offsetWidth; bar.classList.add('shake');
    mood('confused', 1100);
    journal.track('invalid');
    if (Math.random() < 0.6) say('invalid');
    return;
  }
  // stats
  stats.words++;
  stats.letters += res.word.length;
  stats.sparksGrounded += sparksUsed;
  for (const g of res.gems) stats.gems[g]++;
  if (res.word.length > (stats.longest || '').length) stats.longest = res.word;
  if (!stats.bestWord || res.points > stats.bestWord.points) stats.bestWord = { word: res.word, points: res.points };
  if (res.bonusWord) stats.bonusWords++;
  journal.track('word', { len: res.word.length, input: inputMode, sparks: sparksUsed, gems: res.gems, score: game.score });
  if (res.bonusWord) journal.track('bonus');
  inputMode = 'tap';

  // fx
  sfx.word(res.word.length);
  for (const s of spots) sparks(s.xy[0], s.xy[1], KIND_COLOR[s.kind], res.word.length >= 6 ? 10 : 6);
  const wb = $('#wordBar').getBoundingClientRect();
  floatText('+' + fmt(res.points), wb.left + wb.width / 2, wb.top + wb.height / 2, res.extras.length ? '#8ef4d3' : undefined);
  res.extras.forEach((e, i) => setTimeout(() => toast(`${e.label}  +${fmt(e.points)}`, e.label.includes('complete') || e.label.startsWith('Bonus') ? 'gold' : 'good'), 150 + i * 220));
  const sc = $('#score'); sc.classList.remove('bump'); void sc.offsetWidth; sc.classList.add('bump');

  // Sprocket's reaction scales with how well you're doing.
  const n = res.word.length;
  streak = n >= 5 ? streak + 1 : 0;
  shortStreak = n === 3 ? shortStreak + 1 : 0;
  bot.addHype((n <= 3 ? -8 : n === 4 ? 2 : n === 5 ? 9 : n === 6 ? 15 : n === 7 ? 24 : 36) + (res.bonusWord ? 25 : 0) + (sparksUsed ? 6 : 0) + (streak >= 3 ? 5 : 0));
  if (res.bonusWord) { mood('love', 2000); say('bonus'); }
  else if (n >= 8 || res.points >= 1000) { mood('ecstatic', 1700); say('epic'); }
  else if (n >= 6) { mood('happy', 1500); say(bot.hype >= 80 ? 'onfire' : 'great'); }
  else if (streak >= 3) { mood('happy', 1200); say(undefined, `Combo ×${streak}! ${pick(QUIPS.combo)}`); }
  else if (sparksUsed) { mood('happy', 1100); say('grounded'); }
  else if (n === 5) { mood('impressed', 1000); if (Math.random() < 0.5) say('good'); }
  else if (shortStreak >= 3) { mood('meh', 1500); say('shortStreak'); }
  else if (n === 3) { mood('meh', 700); if (Math.random() < 0.3) say('short'); }
  else { mood('pumped', 700); if (Math.random() < 0.3) say('ok'); }

  lastKey = '';
  render();
  updateHUD();
  if (game.pendingEndTurn) {
    busy = true;
    setTimeout(() => {
      game.pendingEndTurn = false;
      game.endTurn();
      busy = false;
      render();
      updateHUD();
      if (!game.over) save();
    }, 320);
  } else if (!game.over) save();
}

function clearSelection() {
  if (!game?.selection.length) return false;
  game.selection = [];
  lastKey = '';
  sfx.deselect();
  render();
  return true;
}

function scramble() {
  if (!canPlay()) return;
  game.scramble();
  stats.scrambles++;
  journal.track('scramble');
  lastKey = '';
  // letters changed in place: refresh every tile with a little wiggle
  for (const el of tileEls.values()) addFx(el, 'flash', 750);
  render();
  updateHUD();
  if (!game.over) save();
}

function onGameEvent(type, data) {
  switch (type) {
    case 'fry':
      pendingFry.push(...data);
      sfx.fry();
      mood('flinch', 600);
      break;
    case 'sparkSpawn':
      journal.track('spark');
      sfx.spark();
      if (Math.random() < 0.5) say('spark');
      { const p = game.find(data.id); if (p) bot.glance(tileScreenPoint(p), 1400); }
      mood('alarm', 800);
      break;
    case 'gem':
      journal.track('gem', { kind: data.kind });
      setTimeout(() => sfx.gem(), 250);
      { const p = game.find(data.tile.id); if (p) bot.glance(tileScreenPoint(p), 1500); }
      mood('impressed', 1300);
      toast(`${GEMS[data.kind].name} tile! ×${GEMS[data.kind].mult} word bonus`, '');
      break;
    case 'scramble':
      sfx.scramble();
      mood('dizzy', 1000);
      say('scramble');
      break;
    case 'levelUp':
      journal.track('level', { level: data });
      levelUpBg(data);
      setTimeout(() => sfx.levelUp(), 200);
      toast(`Level ${data}!`, 'gold');
      say('level');
      mood('dance', 2200);
      break;
    case 'stashUnlocked':
      journal.track('stash');
      setTimeout(() => toast(`New stash: ${data.icon} ${data.name}`, 'gold'), 600);
      break;
    case 'stashComplete':
      stats.stashesDone++;
      journal.track('stashDone');
      break;
    case 'gameOver':
      setTimeout(() => endGame(), 50);
      break;
  }
}

// One spark hitting the tile below it: arc, crackle, then (if the tile dies) a blowout.
function surgeFx(h) {
  const [ax, ay] = screenCenter(h.c, h.r - 1);
  const [bx, by] = screenCenter(h.c, h.r);
  const from = { x: ax, y: ay + S * 0.35 }, to = { x: bx, y: by };
  lightning(from, to, 0, true);
  lightning(from, to, 110, true);
  lightning(from, to, 220, true);
  const sp = tileEls.get(h.spark);
  if (sp) addFx(sp, 'discharge', FRY_HOLD);
  if (!h.kill) { setTimeout(() => sparks(bx, by, '#4fd8ff', 6), 120); return; }
  setTimeout(() => {
    sparks(bx, by, '#ffe45c', 12);
    sparks(bx, by, '#4fd8ff', 10);
    const ring = document.createElement('div');
    ring.className = 'shock';
    ring.style.cssText = `left:${bx}px;top:${by}px;width:${S * 2}px;height:${S * 2}px`;
    $('#fx').append(ring);
    setTimeout(() => ring.remove(), 600);
    board.classList.remove('jolted'); void board.offsetWidth; board.classList.add('jolted');
    sfx.shatter();
  }, 300);
}

// A jagged lightning bolt between two screen points (drawn on the fx layer).
function lightning(a, b, delay = 0, small = false) {
  if (!a || !b) return;
  setTimeout(() => {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', small ? 'bolt mini' : 'bolt');
    svg.setAttribute('width', innerWidth); svg.setAttribute('height', innerHeight);
    const pts = [];
    const steps = 9, dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
    for (let i = 0; i <= steps; i++) {
      const k = i / steps, off = i === 0 || i === steps ? 0 : (Math.random() - 0.5) * Math.min(60, len * 0.18);
      pts.push(`${a.x + dx * k - (dy / len) * off},${a.y + dy * k + (dx / len) * off}`);
    }
    for (const cls of ['glow', 'core']) {
      const pl = document.createElementNS(NS, 'polyline');
      pl.setAttribute('points', pts.join(' '));
      pl.setAttribute('class', cls);
      svg.append(pl);
    }
    $('#fx').append(svg);
    setTimeout(() => svg.remove(), 700);
  }, delay);
}

function zapRobot() {
  const sp = game.sparks().find((p) => p.t.warned) || game.sparks()[0];
  const r = $('.game-mascot').getBoundingClientRect();
  const target = { x: r.left + r.width / 2, y: r.top + r.height * 0.45 };
  const from = sp ? tileScreenPoint(sp) : null;
  sfx.zap();
  bot.react('zapped', 1700);
  for (let i = 0; i < 3; i++) lightning(from, target, i * 180);
  document.body.classList.remove('zap-flash'); void document.body.offsetWidth; document.body.classList.add('zap-flash');
}

function endGame() {
  zapRobot();
  setTimeout(() => sfx.gameOver(), 900);
  bot.setBase('sad');
  say('over');
  render();
  journal.track('zapped', { mode: game.mode, level: game.level, score: game.score });
  const m = stats[game.mode];
  const records = [];
  m.played++;
  if (game.score > m.best) { m.best = game.score; records.push('score'); }
  if (game.level > m.bestLevel) { m.bestLevel = game.level; records.push('level'); }
  store.del('save.' + game.mode);
  save();
  const missed = game.bestOnBoard();
  setTimeout(() => openGameOver(records, missed), 1100);
}

// ---------- input: pointer ----------
function hitTest(e, f) {
  const rect = board.getBoundingClientRect();
  const x = e.clientX - rect.left, y = e.clientY - rect.top;
  let best = null, bd = Infinity;
  for (const p of game.tiles()) {
    const [cx, cy] = center(p.c, p.r);
    const d = Math.hypot(cx - x, cy - y);
    if (d < bd) { bd = d; best = p; }
  }
  return bd < f * S ? best : null;
}

board.addEventListener('pointerdown', (e) => {
  sfx.ensure();
  if (!canPlay()) return;
  const hit = hitTest(e, 0.95);
  if (!hit) return;
  e.preventDefault();
  board.setPointerCapture(e.pointerId);
  drag = { moved: false, submitOnUp: false };
  const sel = game.selection;
  const idx = sel.indexOf(hit.t.id);
  if (idx >= 0 && idx === sel.length - 1) drag.submitOnUp = true;
  else if (idx >= 0) { game.selection = sel.slice(0, idx + 1); sfx.deselect(); }
  else if (!sel.length || isAdjacent(game.find(sel[sel.length - 1]), hit)) { sel.push(hit.t.id); sfx.select(sel.length); }
  else { game.selection = [hit.t.id]; sfx.select(1); }
  if (game.selection.length <= 1) inputMode = 'tap';
  lastKey = '';
  render();
});

board.addEventListener('pointermove', (e) => {
  if (!drag || !canPlay()) return;
  const hit = hitTest(e, 0.72);
  if (!hit) return;
  const sel = game.selection;
  const last = sel[sel.length - 1];
  if (hit.t.id === last) return;
  if (sel.length >= 2 && hit.t.id === sel[sel.length - 2]) {
    sel.pop(); sfx.deselect(); drag.moved = true; render();
  } else if (!sel.includes(hit.t.id) && last && isAdjacent(game.find(last), hit)) {
    sel.push(hit.t.id); sfx.select(sel.length); drag.moved = true; inputMode = 'drag'; render();
  }
});

const endDrag = (e) => {
  if (!drag) return;
  const d = drag;
  drag = null;
  if (e.type === 'pointerup' && d.submitOnUp && !d.moved) submit();
};
board.addEventListener('pointerup', endDrag);
board.addEventListener('pointercancel', endDrag);

// ---------- activity (keeps Sprocket awake and lets it watch you) ----------
document.addEventListener('pointermove', (e) => {
  lastPointer.x = e.clientX; lastPointer.y = e.clientY; lastPointer.t = performance.now();
  if (e.pointerType === 'mouse') { bot.poke(); }
}, { passive: true });
document.addEventListener('pointerdown', (e) => {
  lastPointer.x = e.clientX; lastPointer.y = e.clientY; lastPointer.t = performance.now();
  bot.poke();
}, { passive: true, capture: true });
document.addEventListener('keydown', () => bot.poke(), { capture: true });
$('.menu-mascot').addEventListener('click', () => { menuBot.react(pick(['wave', 'happy', 'dance', 'love']), 1600); sfx.select(7); });

for (const ev of ['touchend', 'click', 'keydown']) document.addEventListener(ev, () => sfx.unlock(), { capture: true, passive: true });
window.addEventListener('pageshow', () => { if (sfx.ctx) sfx.unlocked = false; });

// ---------- input: keyboard ----------
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (!$('#overlay').hidden) {
    if (e.key === 'Escape' && !$('#overlay .close').hidden) closeOverlay();
    return;
  }
  if (!canPlay()) return;
  const k = e.key.toLowerCase();
  if (k === 'enter') { e.preventDefault(); submit(); }
  else if (k === 'escape') { if (!clearSelection()) openPause(); }
  else if (k === 'backspace') {
    e.preventDefault();
    if (game.selection.length) { game.selection.pop(); sfx.deselect(); lastKey = ''; render(); }
  } else if (/^[a-z]$/.test(k)) {
    sfx.ensure();
    const cur = game.currentWord();
    if (k === 'u' && lastKey === 'q' && cur.endsWith('qu')) { lastKey = 'u'; return; }
    const path = game.findPath(cur + (k === 'q' ? 'qu' : k));
    if (path) { game.selection = path; sfx.select(path.length); inputMode = 'type'; }
    else {
      sfx.invalid();
      const bar = $('#wordBar'); bar.classList.remove('shake'); void bar.offsetWidth; bar.classList.add('shake');
    }
    lastKey = k;
    render();
  }
});

// ---------- action-mode clock ----------
let lastTs = 0;
function loop(ts) {
  requestAnimationFrame(loop);
  const dt = lastTs ? Math.min(0.1, (ts - lastTs) / 1000) : 0;
  lastTs = ts;
  bot.allowBored = canPlay();
  bot.tick(ts);
  menuBot.tick(ts);
  journal.tick(dt, canPlay() && !paused, playState());
  if (!game || game.mode !== 'action' || game.over || paused || !canPlay()) return;
  const changed = game.tick(dt);
  if (game.over) return;
  if (changed) render();
  // fuses + timer readout
  const hot = game.sparks().filter((p) => p.t.deadline != null);
  if (hot.length) {
    const secs = Math.ceil(Math.min(...hot.map((p) => p.t.deadline)) - game.time);
    if (secs !== lastFuseSecond) { lastFuseSecond = secs; sfx.alarm(); render(); }
  } else lastFuseSecond = -1;
  $('#timerInfo').textContent = `Next surge ${Math.max(0, game.surgeInterval - game.surgeTimer).toFixed(1)}s`;
  if (ts - lastSave > 3000) save();
}
requestAnimationFrame(loop);

document.addEventListener('visibilitychange', () => {
  if (document.hidden) { save(); if (game?.mode === 'action' && canPlay()) openPause(); }
});
window.addEventListener('pagehide', () => { save(); journal.stop(playState()); });
document.addEventListener('visibilitychange', () => { if (document.hidden) journal.stop(playState()); });
window.addEventListener('error', (e) => journal.track('error', { msg: (e.message || '') + (e.filename ? ' @' + e.filename.split('/').pop() + ':' + e.lineno : '') }));

// Where the player is right now, for the journal's "last stopped at".
function playState() {
  if (!game || intro || !$('#game').classList.contains('active')) return { mode: 'menu' };
  return { mode: game.mode, lvl: game.level, words: game.words.length, over: !!game.over };
}
window.addEventListener('resize', () => requestAnimationFrame(layout));

// ---------- overlays ----------
function openOverlay(html, { closable = true } = {}) {
  $('#panelBody').innerHTML = html;
  $('#overlay .close').hidden = !closable;
  $('#overlay').hidden = false;
  $('#overlay').dataset.closable = closable ? '1' : '';
}
function closeOverlay() { $('#overlay').hidden = true; }
$('#overlay').addEventListener('pointerdown', (e) => {
  if (e.target.id === 'overlay' && $('#overlay').dataset.closable) closeOverlay();
});

function openPause() {
  openOverlay(`
    <h2>Paused</h2>
    <p>Your game is saved on this device. Pick up any time.</p>
    <div class="btns">
      <button class="btn primary" data-action="close">Resume</button>
      <button class="btn ghost" data-action="howto">How to play</button>
    </div>
    <div class="btns">
      <button class="btn ghost" data-action="menu">Save &amp; quit to menu</button>
      <button class="btn ghost" data-action="restart">Restart</button>
    </div>`);
}

function openGameOver(records, missed) {
  const g = game;
  const rec = (k) => (records.includes(k) ? ' new' : '');
  openOverlay(`
    <h2>${g.mode === 'classic' ? 'Zapped!' : 'Short circuit!'}</h2>
    <p>A spark reached the bottom row and zapped Sprocket. It's fine. Mostly. Its antenna is still buzzing.</p>
    <div class="big-score">${fmt(g.score)}${records.includes('score') ? '<span class="chip">New best!</span>' : ''}</div>
    <div class="stat-grid">
      <div class="stat${rec('level')}"><span>Level</span><b>${g.level}</b></div>
      <div class="stat"><span>Words</span><b>${g.words.length}</b></div>
      <div class="stat"><span>Best word</span><b>${g.best ? esc(g.best.word) + ` <small>${fmt(g.best.points)}</small>` : '—'}</b></div>
      <div class="stat"><span>Longest</span><b>${esc(g.longest || '—')}</b></div>
      <div class="stat"><span>Bonus words</span><b>${g.bonusFound}</b></div>
      ${missed ? `<div class="stat"><span>Sprocket spotted</span><b>${esc(missed.word)} <small>${fmt(missed.points)}</small></b></div>` : ''}
    </div>
    <div class="btns">
      <button class="btn primary" data-action="new-${g.mode}">Play again</button>
      <button class="btn ghost" data-action="menu">Menu</button>
    </div>`, { closable: false });
}

function openHowTo() {
  openOverlay(`
    <h2>How to play</h2>
    <p>Link touching letters on the honeycomb to spell words of <b>3+ letters</b>. Tap tiles one by one or drag across them, or just type on a keyboard. Tap the last tile again (or press <b>Enter</b>) to submit.</p>
    <h3>Longer words, shinier tiles</h3>
    <ul>
      <li><span class="tilechip mint">A</span><b>Mint</b> (5 letters): drops in from the top, ×1.25 word</li>
      <li><span class="tilechip amber">A</span><b>Amber</b> (6 letters): appears on the board, ×1.5 word</li>
      <li><span class="tilechip cobalt">A</span><b>Cobalt</b> (7 letters): ×2 word</li>
      <li><span class="tilechip prism">A</span><b>Prism</b> (8+ letters): ×3 word</li>
    </ul>
    <p>Gem bonuses stack. Gems also take several surges before a spark shorts them out. Each special tile also has a shape marker (● ▲ ◆ ★ ⚡), so you never need to tell them apart by colour.</p>
    <h3><span class="tilechip spark">A</span>Sparks</h3>
    <p>Spark tiles are live wires, and they're always vowels. They drop into random columns, rarely at first and more often as you level up (short words make drops more likely). Each turn a spark shorts out the tile beneath it and sinks a row. Use it in a word to ground it. Only one spark can sit on the bottom row at a time. If one reaches the bottom row:</p>
    <ul>
      <li><b>Classic:</b> use it in your very next word, or it zaps Sprocket and the game is over.</li>
      <li><b>Action:</b> sparks drop and surge on a clock, and you have 10 seconds once one reaches the bottom.</li>
    </ul>
    <h3>Sprocket &amp; bonuses</h3>
    <ul>
      <li>Tap <b>Sprocket</b> the robot to reshuffle the whole board. Careful: sparks rush in. Sprocket watches the board, cheers your big words and gets bored if you leave it hanging.</li>
      <li>Spell the <b>Bonus word</b> for escalating points (300, 600, 900…) and a gem.</li>
      <li>Some words belong to themed <b>Stashes</b>. Find one to unlock the stash, then collect them all across games for +2,000.</li>
    </ul>
    <p class="small">Keys: letters type · Enter submit · Backspace undo · Esc clear / pause. Everything saves automatically on this device.</p>
    <div class="btns"><button class="btn ghost" data-action="replay-intro">Replay intro</button><button class="btn primary" data-action="close">Got it</button></div>`);
}

function openStats() {
  const s = stats;
  const avg = s.words ? (s.letters / s.words).toFixed(2) : '0';
  openOverlay(`
    <h2>Stats</h2>
    <p class="small">Saved on this device${s.firstPlayed ? ` since ${s.firstPlayed}` : ''}.</p>
    <h3>Classic</h3>
    <div class="stat-grid">
      <div class="stat"><span>Games</span><b>${s.classic.played}</b></div>
      <div class="stat"><span>Best score</span><b>${fmt(s.classic.best)}</b></div>
      <div class="stat"><span>Best level</span><b>${s.classic.bestLevel}</b></div>
    </div>
    <h3>Action</h3>
    <div class="stat-grid">
      <div class="stat"><span>Games</span><b>${s.action.played}</b></div>
      <div class="stat"><span>Best score</span><b>${fmt(s.action.best)}</b></div>
      <div class="stat"><span>Best level</span><b>${s.action.bestLevel}</b></div>
    </div>
    <h3>Words</h3>
    <div class="stat-grid">
      <div class="stat"><span>Words made</span><b>${fmt(s.words)}</b></div>
      <div class="stat"><span>Avg length</span><b>${avg}</b></div>
      <div class="stat"><span>Longest</span><b>${esc(s.longest || '—')}</b></div>
      <div class="stat"><span>Best word</span><b>${s.bestWord ? esc(s.bestWord.word) + ` <small>${fmt(s.bestWord.points)}</small>` : '—'}</b></div>
      <div class="stat"><span>Bonus words</span><b>${s.bonusWords}</b></div>
      <div class="stat"><span>Sparks grounded</span><b>${s.sparksGrounded}</b></div>
      <div class="stat"><span>Gems used</span><b>${Object.values(s.gems).reduce((a, b) => a + b, 0)}</b></div>
      <div class="stat"><span>Stashes done</span><b>${s.stashesDone} / ${hoards.length}</b></div>
      <div class="stat"><span>Reshuffles</span><b>${s.scrambles}</b></div>
    </div>
    <h3>Field reports</h3>
    <p class="small">Vowel Play keeps an anonymous play journal in this browser: sessions, play time, how far games get and how they end, and word lengths (never the words). No names, nothing that identifies you, and nothing leaves unless you send it. A report opens as a public GitHub issue you can read before submitting. <a href="stats/" target="_blank" rel="noopener">See what players have learned</a>.</p>
    <div class="report-row">
      <button class="btn ghost" data-action="report-toggle">Journal: <b>${journal.on ? 'On' : 'Off'}</b></button>
      <span class="small">${journal.on ? esc(journal.summary()) : 'Off: nothing is recorded'}</span>
    </div>
    <div class="btns">
      <button class="btn" data-action="report-send" ${journal.on ? '' : 'disabled'}>📨 Send a field report</button>
      <button class="btn ghost" data-action="report-view" ${journal.on ? '' : 'disabled'}>What's in it?</button>
    </div>
    <div class="btns"><button class="btn ghost" data-action="reset-stats">Reset stats</button><button class="btn primary" data-action="close">Done</button></div>`);
}

function openStashes(focus) {
  if (!hoards.length) return;
  if (focus) {
    const h = hoards.find((x) => x.id === focus);
    const got = new Set(hoardProgress[h.id] || []);
    openOverlay(`
      <h2>${h.icon} ${esc(h.name)}</h2>
      <p>${got.size} of ${h.words.length} found. Complete it in any game for +2,000.</p>
      <div class="stash-words">${h.words.map((w) => `<span class="${got.has(w) ? 'got' : ''}">${esc(w)}</span>`).join('')}</div>
      <div class="btns"><button class="btn ghost" data-action="stashes">All stashes</button><button class="btn primary" data-action="close">Done</button></div>`);
    return;
  }
  const cards = hoards.map((h) => {
    const n = (hoardProgress[h.id] || []).length;
    const locked = n === 0;
    const done = n === h.words.length;
    return `<button class="stash${locked ? ' locked' : ''}${done ? ' done' : ''}" ${locked ? 'disabled' : `data-action="stash" data-id="${h.id}"`}>
      <span class="icon">${locked ? '🔒' : h.icon}</span>
      <b>${locked ? '???' : esc(h.name)}</b>
      <span class="small">${locked ? 'Find a word to unlock' : `${n} / ${h.words.length}`}</span>
      <div class="bar"><div style="width:${(n / h.words.length) * 100}%"></div></div>
    </button>`;
  }).join('');
  openOverlay(`
    <h2>Stashes</h2>
    <p>Sprocket collects themed words. Spell any word from a stash to unlock it and see the whole list.</p>
    <div class="stash-grid">${cards}</div>
    <div class="btns"><button class="btn primary" data-action="close">Done</button></div>`);
}

// ---------- buttons ----------
document.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-action]');
  if (!btn) return;
  sfx.ensure();
  const a = btn.dataset.action;
  switch (a) {
    case 'new-classic': startGame('classic', false); break;
    case 'new-action': startGame('action', false); break;
    case 'continue-classic': startGame('classic', true); break;
    case 'continue-action': startGame('action', true); break;
    case 'howto': openHowTo(); break;
    case 'replay-intro': {
      // Replay the demo, then come back to whatever was going on.
      const mode = game && !game.over ? game.mode : null;
      if (mode) save();
      closeOverlay();
      settings.introSeen = false;
      runIntro().then(() => (mode ? startGame(mode, true) : show('menu')));
      break;
    }
    case 'stats': openStats(); break;
    case 'stashes': openStashes(); break;
    case 'stash': openStashes(btn.dataset.id); break;
    case 'close': closeOverlay(); break;
    case 'pause': if (game && !game.over) openPause(); break;
    case 'submit': submit(); break;
    case 'clear': clearSelection(); break;
    case 'scramble': scramble(); break;
    case 'menu': save(); closeOverlay(); show('menu'); break;
    case 'restart': if (confirm('Abandon this game and start over?')) startGame(game.mode, false); break;
    case 'reset-stats':
      if (confirm('Reset all stats? Stash progress is kept.')) { Object.assign(stats, freshStats()); save(); openStats(); }
      break;
    case 'report-toggle':
      settings.reports = !journal.on;
      store.set('settings', settings);
      if (journal.on) journal.save(); else store.del('journal');
      if (!journal.on) journal.load();
      openStats();
      break;
    case 'report-send': {
      if (!journal.on) break;
      const { title, body } = journal.report(playState());
      journal.J.reports++; journal.save();
      window.open(`https://github.com/${reportRepo()}/issues/new?template=field-report.md&title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`, '_blank', 'noopener');
      openStats();
      break;
    }
    case 'report-view': {
      const { body } = journal.report(playState());
      openOverlay(`<h2>What a field report contains</h2><p class="small">Nothing is sent unless you press Send and then Submit on GitHub.</p><pre class="report-pre">${esc(body)}</pre>
        <div class="btns"><button class="btn ghost" data-action="stats">Back</button><button class="btn primary" data-action="report-send">📨 Send it</button></div>`);
      break;
    }
    case 'sound':
      settings.sound = !settings.sound;
      sfx.enabled = settings.sound;
      document.body.classList.toggle('muted', !settings.sound);
      store.set('settings', settings);
      break;
  }
});

refreshMenu();

// Handy for debugging from the console.
Object.defineProperty(window, "vowelPlay", { get: () => ({ game, stats, render, submit, bot }) });

