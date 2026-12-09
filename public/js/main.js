import { Game, ROWS, POINTS, GEMS, levelTarget, isAdjacent, neighbors, COMBO, STEP } from './game.js';
// This build's id (deploys add ?v=<commit> to every script), so a leaderboard replay uses the same
// rules. Local copies have none and aren't ranked, unless testing with ?telemetry (then 'dev').
const BUILD = new URL(import.meta.url).searchParams.get('v') || (/[?&]telemetry=/.test(location.search) ? 'dev' : null);
import { Dictionary } from './dict.js';
import { store, freshStats } from './store.js';
import { Sfx } from './audio.js';
import { QUIPS } from './quips.js';
import { Robot, dress, robotSVG } from './robot.js';
import { AVATARS, OUTFITS, THEMES, ITEMS, FREE, rewardNeed } from './looks.js';
import { Journal, COLLECTOR_BASE } from './journal.js';
import { Leaderboard, untilReset } from './leaderboard.js';
import { step, hideTip, stepShowing } from './tips.js';
import { Definer, setThemes } from './defs.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const fmt = (n) => n.toLocaleString();
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// What players call each mode. Inside the game (saves, leaderboard, replays) they keep their
// original ids: 'action' is Challenge, the main mode; 'classic' is Endless.
const MODE_NAME = { action: 'Challenge', classic: 'Endless' };
const MODE_ORDER = ['action', 'classic'];
const showCh = (ch) => (ch === 'qu' ? 'Qu' : ch.toUpperCase());
// Each level nudges the palette a little: the hue drifts gently within the
// purple-blue family (11° per level) and the
// background glows move.
function setLevelLook(level) {
  const k = level - 1;
  const root = document.documentElement.style;
  const th = THEMES[wallet.theme] || THEMES.midnight;   // Midnight: zigzag 225° (blue) ↔ 305° (violet)
  const t = (k * 11 + 40) % (2 * th.swing);             // 11° per level
  root.setProperty('--hue', String((th.base + (t < th.swing ? t : 2 * th.swing - t)) % 360));
  root.setProperty('--accent', th.accent);
  root.setProperty('--accent2', th.accent2);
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
journal.sessionStart({ saved: !!(store.get('save.classic', null) || store.get('save.action', null)) });
const lb = new Leaderboard(settings, journal.P.id);
const definer = new Definer();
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
// Stashes can change between versions (a word moves to a better stash, or one is added). Every
// word a player has found counts wherever it lives now, and nothing that left a stash lingers.
function fitProgress() {
  const found = new Set(Object.values(hoardProgress).flat());
  for (const id of Object.keys(hoardProgress)) delete hoardProgress[id];
  for (const h of hoards) {
    const got = h.words.filter((w) => found.has(w));
    if (got.length) hoardProgress[h.id] = got;
  }
  store.set('hoards', hoardProgress);
}
let hoards = [];

// ---------- coins and unlocks (this device only; never part of the score) ----------
// wallet: { coins, owned: [item ids], look: { avatar, hat, face, neck }, theme, earned (all-time) }
const wallet = (() => {
  const w = store.get('wallet', {});
  return { coins: w.coins || 0, earned: w.earned || 0, owned: [...new Set([...(w.owned || []), ...FREE])], look: { avatar: 'sprocket', ...(w.look || {}) }, theme: w.theme || 'midnight' };
})();
const saveWallet = () => { if (!resetting) store.set('wallet', wallet); };
const owns = (id) => wallet.owned.includes(id);
let gameCoins = 0; // earned this game
const SNIFF_COST = 15;
function earn(n) {
  if (!n || intro) return;
  wallet.coins += n; wallet.earned += n; gameCoins += n;
  saveWallet();
}
function grant(id) {
  if (owns(id)) return false;
  wallet.owned.push(id);
  saveWallet();
  return true;
}
// A stash reward, once enough of its words are found.
function checkReward(stash) {
  const item = Object.values(ITEMS).find((i) => i.reward === stash.id);
  if (!item || owns(item.id) || (hoardProgress[stash.id] || []).length < rewardNeed(stash)) return;
  grant(item.id);
  journal.track('ui', { k: 'reward' });
  setTimeout(() => { toast(`🎁 ${stash.icon} Unlocked: ${item.name}! Try it in the Shop.`, 'gold'); sfx.levelUp(); mood('love', 1800); }, 900);
}
dress(wallet.look);

const dict = new Dictionary();
const ready = Promise.all([
  dict.load(),
  fetch('data/hoards.json').then((r) => r.json()).then((h) => { hoards = h; setThemes(h); fitProgress(); }),
]).then(() => {
  $('#dictStatus').textContent = `${fmt(dict.list.length)} words ready`;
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
let tipFreeze = 0;     // Action: the clock waits while Sprocket points out the first spark
const hint = { clock: 0, ids: null };


function show(id) {
  $$('.screen').forEach((s) => s.classList.toggle('active', s.id === id));
  if (id === 'menu') refreshMenu();
}

function refreshMenu() {
  $('.board-btn').hidden = !lb.on;
  $('#menuCoins').textContent = fmt(wallet.coins);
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
  const hi = hint.ids ? hint.ids.indexOf(t.id) : -1;
  if (hi >= 0) { cls.push('hint'); el.style.setProperty('--i', hi); }
  for (const f of el._fx) cls.push(f);
  if (el.classList.contains('no-anim')) cls.push('no-anim');
  const name = cls.join(' ');
  if (el.className !== name) el.className = name;
  const tip = GEMS[t.kind] ? `${GEMS[t.kind].name} gem: ×${GEMS[t.kind].mult} word score` : t.kind === 'spark' ? 'Spark! Use it in a word before it reaches the bottom' : '';
  if ((el.dataset.tip || '') !== tip) { if (tip) el.dataset.tip = tip; else delete el.dataset.tip; }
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
  // the hint's path, if its tiles are all still there
  const hp = hint.ids ? hint.ids.map((id) => game.find(id)) : [];
  if (hint.ids && hp.some((p) => !p)) hint.ids = null;
  $('#hintLine').setAttribute('points', hint.ids ? hp.map(({ c, r }) => center(c, r).join(',')).join(' ') : '');
}

function updateWord() {
  const word = game.currentWord();
  const valid = game.isValid(word);
  const bar = $('#wordBar');
  bar.classList.toggle('valid', valid);
  board.classList.toggle('valid', valid);
  const hot = game.over ? [] : game.sparks().filter((p) => p.t.warned);
  bar.classList.toggle('danger', hot.length > 0);
  const howTo = hint.ids ? 'Try the glowing tiles' : (settings.turns || 0) < 10 ? 'Tap, drag, or type letters' : '';
  const note = !hot.length ? howTo
    : game.mode === 'classic' ? '⚡ Spark on the bottom! Use it now'
    : `⚡ Spark on the bottom! ${Math.max(0, Math.ceil(Math.min(...hot.map((p) => p.t.deadline ?? game.time + 10)) - game.time))}s to use it`;
  $('#word').innerHTML = word ? esc(word) : `<span class="hint">${note}</span>`;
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
  $('#modeLabel').textContent = intro ? 'Intro' : MODE_NAME[game.mode];
  setLevelLook(game.level);
  updateBest();
}

// Your best score in this mode, shown live under the score. It's saved the moment you pass it,
// not just when the game ends.
const runStart = { best: 0, level: 0, cheered: false }; // records as they stood when this game began
function updateBest() {
  if (!game || intro) { $('#bestLine').hidden = true; return; }
  const m = stats[game.mode];
  if (game.score > m.best) {
    m.best = game.score;
    if (!runStart.cheered && runStart.best > 0) {
      runStart.cheered = true;
      setTimeout(() => { toast('🏆 New high score!', 'gold'); mood('ecstatic', 1500); }, 500);
    }
  }
  if (game.level > m.bestLevel) m.bestLevel = game.level;
  const el = $('#bestLine');
  el.hidden = false;
  el.classList.toggle('beat', runStart.best > 0 && game.score > runStart.best);
  $('#bestScore').textContent = fmt(m.best);
}

function updateDanger() {
  const hot = game.sparks().filter((p) => p.t.warned);
  board.classList.toggle('danger', hot.length > 0);
  if (hot.length > lastHot && !game.over) { say('danger'); sfx.alarm(); announce('Spark on the bottom row. Use it in your next word.'); }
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
  else if (combo.over > 0) m = 'overdrive';
  else {
    const w = game.currentWord();
    if (w.length >= 6 && game.isValid(w)) m = 'excited';
    else if (w.length >= 5) m = 'focus';
    else if (combo.charge >= 60) m = 'charged';
    else if (bot.hype >= 75) m = 'pumped';
    else if (bot.hype <= 18) m = 'meh';
  }
  bot.setBase(m);
}
// In overdrive Sprocket keeps dancing: other reactions wait, unless a spark is on the bottom row.
const sparkOnFloor = () => !!game && game.sparks().some((p) => p.t.warned);
function mood(m, ms = 1200) {
  if (combo.over > 0 && m !== 'overdrive' && !sparkOnFloor()) return;
  bot.react(m, ms);
}
let bubbleUntil = 0;
function say(kind, text, ms = 3000) {
  const b = $('#bubble');
  // a quick quip never cuts off a tip or a hint that's still being read
  if (ms <= 3000 && performance.now() < bubbleUntil) return;
  b.textContent = text || pick(QUIPS[kind]);
  if (ms > 3000) announce(b.textContent);
  b.classList.remove('pop', 'show'); void b.offsetWidth; b.classList.add('pop', 'show');
  clearTimeout(bubbleTimer);
  bubbleUntil = ms > 3000 ? performance.now() + ms - 500 : 0;
  bubbleTimer = setTimeout(() => b.classList.remove('show'), ms);
}
// for screen readers: a polite announcement of what just happened
function announce(text) { const sr = $('#sr'); sr.textContent = ''; setTimeout(() => { sr.textContent = text; }, 30); }
function hush() { clearTimeout(bubbleTimer); bubbleUntil = 0; $('#bubble').classList.remove('show'); }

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
    s.className = 'fx-dot';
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
async function startGame(mode, resume, why) {
  await ready;
  if (!dict.list) return;
  if (!resume && !settings.introSeen) await runIntro();
  for (const el of tileEls.values()) el.remove();
  tileEls.clear();
  game = new Game(mode, dict, hoards, hoardProgress);
  const saved = resume ? store.get('save.' + mode, null) : null;
  if (saved) game.load(saved); else { game.start({ version: BUILD }); store.del('save.' + mode); }
  if (saved && game.version !== BUILD) game.ranked = false; // started on an older build: its rules may differ
  journal.track(saved ? 'resume' : 'start', { mode, why });
  game.listener = onGameEvent;
  if (!saved) gameCoins = 0;
  // a resumed game may already be the record holder: compare against the record before this game
  const m0 = stats[mode];
  Object.assign(runStart, saved ? { best: m0.best, level: m0.bestLevel, cheered: game.score >= m0.best } : { best: m0.best, level: m0.bestLevel, cheered: false });
  if (!stats.firstPlayed) stats.firstPlayed = new Date().toISOString().slice(0, 10);
  closeOverlay();
  show('game');
  bot.setHype(35);
  streak = 0; shortStreak = 0;
  resetCombo();
  clearHint();
  bot.poke();
  bot.react('wave', 1500);
  if (!saved) { settings.games = (settings.games || 0) + 1; store.set('settings', settings); }
  if (settings.turns == null) { settings.turns = stats.words || 0; store.set('settings', settings); } // players from before hints count as experienced
  if (!saved && Date.now() - (window.__introEnd || 0) < 2500) { /* keep the skip line up */ }
  else if ((settings.games || 0) <= 2 && !saved) say(undefined, 'Link touching letters into words. Quick words charge my battery, and keep the ⚡ sparks off the bottom!', 6500);
  else say('start', saved ? 'Welcome back! Right where you left it.' : undefined);
  updateHUD();
  requestAnimationFrame(layout);
  paused = false;
  renderRank();
  lb.fetch(mode).then(renderRank);
  if (mode === 'action' && saved) openPause();
  save();
}

let resetting = false; // set while wiping progress, so nothing gets saved back on the way out
function save() {
  if (intro || resetting) return;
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

// Wait for the player to tap (or click, or press Enter) before the next step of the intro.
// A pulsing prompt sits under Sprocket's words. Taps in the first moment don't count, so a
// double tap can't skip a step by accident.
const TAP = matchMedia('(pointer: coarse)').matches ? 'Tap' : 'Click';
const CONTINUE = TAP === 'Tap' ? 'Tap to continue ›' : 'Click or press Enter to continue ›';
function introNext(label = CONTINUE) {
  return new Promise((resolve, reject) => {
    if (intro.skipped) return reject(SKIPPED);
    const say = $('#guide .guide-say');
    const tag = document.createElement('span');
    tag.className = 'tut-next';
    tag.textContent = label;
    say.append(tag);
    placeSay();
    const t0 = performance.now();
    const finish = () => { intro.next = null; intro.waiters.delete(skip); tag.remove(); };
    const skip = () => { finish(); reject(SKIPPED); };
    intro.next = () => { if (performance.now() - t0 < 450) return; finish(); sfx.select(1); resolve(); };
    intro.waiters.add(skip);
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

// ---------- the intro guide: Sprocket flies over to each thing it explains ----------
// A second Sprocket (the one in the card hides meanwhile) hovers beside each spot, points at it
// with an arm, and a spotlight dims everything else, so the eye lands in the right place.
const guide = { bot: null };
const gEl = () => $('#guide');
function guideBot() {
  if (!guide.bot) guide.bot = new Robot($('#guide .guide-bot'), { allowBored: false });
  return guide.bot;
}
const rectOf = (els) => {
  const rs = els.filter(Boolean).map((e) => (e.getBoundingClientRect ? e.getBoundingClientRect() : e));
  if (!rs.length) return null;
  const left = Math.min(...rs.map((r) => r.left)), top = Math.min(...rs.map((r) => r.top));
  const right = Math.max(...rs.map((r) => r.right)), bottom = Math.max(...rs.map((r) => r.bottom));
  return { left, top, right, bottom, width: right - left, height: bottom - top };
};
const tilesRect = (ids) => rectOf(ids.map((id) => tileEls.get(id)));
function spot(r, pad = 8) {
  const el = $('#guide .spot');
  if (!r) { el.classList.remove('on'); return; }
  Object.assign(el.style, { left: r.left - pad + 'px', top: r.top - pad + 'px', width: r.width + pad * 2 + 'px', height: r.height + pad * 2 + 'px' });
  el.classList.add('on');
}
function guideSay(text) {
  const b = $('#guide .guide-say');
  b.textContent = text;
  b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop');
  announce(text);
  placeSay();
}
function placeSay() {
  const b = $('#guide .guide-say'), bot = $('#guide .guide-bot');
  const x = guide.x || 0, y = guide.y || 0, B = bot.offsetWidth;
  const w = b.offsetWidth, h = b.offsetHeight;
  const below = y + B + h + 14 < innerHeight;
  b.style.left = Math.max(8, Math.min(innerWidth - w - 8, x + B / 2 - w / 2)) + 'px';
  b.style.top = (below ? y + B + 6 : y - h - 6) + 'px';
  b.classList.toggle('above', !below);
}
// Move beside a target (or to a point) and point at it.
async function guideTo(r, text, ms = 650) {
  const bot = $('#guide .guide-bot');
  const B = bot.offsetWidth, m = 10, vw = innerWidth, vh = innerHeight;
  let x, y;
  if (r) {
    const cy = r.top + r.height / 2 - B / 2, cx = r.left + r.width / 2 - B / 2;
    const fits = (c) => c.x >= 4 && c.x + B <= vw - 4 && c.y >= 4 && c.y + B <= vh - 4;
    const c = [{ x: r.right + m, y: cy }, { x: r.left - m - B, y: cy }, { x: cx, y: r.bottom + m }, { x: cx, y: r.top - m - B }].find(fits)
      || { x: Math.max(4, Math.min(vw - B - 4, r.right + m)), y: Math.max(4, Math.min(vh - B - 4, cy)) };
    ({ x, y } = c);
  } else { x = vw / 2 - B / 2; y = vh * 0.3; }
  guide.x = x; guide.y = y;
  bot.style.transform = `translate(${x}px, ${y}px)`;
  const svg = bot.querySelector('svg');
  if (r) {
    // aim an arm: the shoulders sit at (42,95) and (78,95) in the robot's 136x142 drawing
    const k = B / 142, ox = (B - 136 * k) / 2;
    const tx = r.left + r.width / 2, ty = r.top + r.height / 2;
    const right = tx >= x + B / 2;
    const sx = x + ox + ((right ? 78 : 42) + 8) * k, sy = y + (95 + 10) * k;
    const ang = (Math.atan2(ty - sy, tx - sx) * 180) / Math.PI;
    svg.style.setProperty('--point', `${right ? ang - 45 : ang - 135}deg`);
    svg.dataset.point = right ? 'r' : 'l';
    guideBot().glance({ x: tx, y: ty }, 60000);
  } else { delete svg.dataset.point; guideBot().glance(null, 0); }
  if (text) guideSay(text); else placeSay();
  await introWait(ms);
  placeSay();
}
function guideStart() {
  const home = $('.game-mascot').getBoundingClientRect();
  const bot = $('#guide .guide-bot');
  guideBot();
  gEl().classList.add('on', 'instant');
  const B = bot.offsetWidth;
  guide.x = home.left + home.width / 2 - B / 2; guide.y = home.top + home.height / 2 - B / 2;
  bot.style.transform = `translate(${guide.x}px, ${guide.y}px)`;
  void bot.offsetWidth;
  gEl().classList.remove('instant');
  document.body.classList.add('guided');
}
async function guideEnd() {
  spot(null);
  $('#guide .guide-say').textContent = '';
  const home = $('.game-mascot').getBoundingClientRect(), bot = $('#guide .guide-bot');
  const B = bot.offsetWidth;
  delete bot.querySelector('svg').dataset.point;
  bot.style.transform = `translate(${home.left + home.width / 2 - B / 2}px, ${home.top + home.height / 2 - B / 2}px)`;
  await new Promise((r) => setTimeout(r, 600));
  gEl().classList.remove('on');
  document.body.classList.remove('guided');
}

async function introScript(ids) {
  guideStart();
  const g = guideBot();
  await guideTo(null, "Hi, I'm Sprocket! Let me show you around.", 700);
  g.react('wave', 1600);
  await introNext();

  // 1. spelling
  spot(tilesRect(ids.word));
  await guideTo(tilesRect(ids.word), 'Link touching letters to spell a word. Watch!');
  await introWait(900);
  await traceWord(ids.word, 420, () => guideSay('…then tap the last letter again to send it.'));
  g.react('happy', 1200);
  await introWait(700);
  spot($('.score-wrap').getBoundingClientRect());
  await guideTo($('.score-wrap').getBoundingClientRect(), 'Words score points. Longer words score way more!');
  await introNext();

  // 2. gems
  spot(tilesRect(ids.planet));
  await guideTo(tilesRect(ids.planet), 'Longer words earn gem tiles…');
  await introWait(900);
  await traceWord(ids.planet, 300);
  // keep the new gem out of the spark's path in column 5
  let gem = [...game.tiles()].find((q) => q.t.kind !== 'normal' && q.t.kind !== 'spark');
  if (gem && gem.c === 5) {
    const kind = gem.t.kind; gem.t.kind = 'normal'; gem.t.hp = 1;
    const alt = [...game.tiles()].find((q) => q.c <= 3 && q.t.kind === 'normal');
    alt.t.kind = kind; alt.t.hp = GEMS[kind].hp; alt.t.flash = true; gem = alt;
  }
  render();
  if (gem) {
    const r = tileEls.get(gem.t.id).getBoundingClientRect();
    spot(r, 10);
    sfx.gem();
    g.react('impressed', 1600);
    await guideTo(r, 'A gem! Use it in a word to multiply the score.');
    await introNext();
  }

  // 3. sparks
  const sp = game.cols[5][4];
  sp.kind = 'spark'; sp.ch = 'a'; sp.fresh = false; sp.flash = true;
  render();
  sfx.spark();
  g.react('alarm', 900);
  const spRect = () => tileEls.get(sp.id).getBoundingClientRect();
  spot(spRect(), 10);
  await guideTo(spRect(), 'Uh oh, a spark! It burns the tile below it and sinks, bit by bit.');
  await introNext(`${TAP} to watch it sink ›`);
  for (let i = 0; i < 3; i++) {
    game.surge();
    render();
    await new Promise((r) => setTimeout(r, 280));
    spot(spRect(), 10);
    await introWait(1000);
  }
  sp.warned = true;
  render();
  const floor = rectOf(game.cols.map((col) => tileEls.get(col[ROWS - 1].id)));
  spot(floor, 6);
  g.react('panic', 2000);
  await guideTo(spRect(), "If it reaches the bottom and you don't use it… it zaps me!");
  await introNext();

  // 4. ground it
  spot(tilesRect([ids.z, sp.id, ids.p]));
  await guideTo(tilesRect([ids.z, sp.id, ids.p]), 'Use the spark in a word to ground it.');
  await introWait(900);
  await traceWord([ids.z, sp.id, ids.p], 380);
  g.react('happy', 1400);
  guideSay('Phew. Grounded!');
  await introNext();

  // 5. the battery
  const bat = $('#battery');
  spot(bat.getBoundingClientRect(), 10);
  await guideTo(bat.getBoundingClientRect(), 'Make words quickly to charge my battery. Fill it for OVERDRIVE: big points!');
  for (const c of [30, 60, 90]) { introCharge = c; tickCombo(); bumpBattery(); await introWait(600); }
  g.react('charged', 1200);
  await introNext();
  introCharge = null; tickCombo();

  // 6. bonus word
  const bonus = $('.bonus-card').getBoundingClientRect();
  spot(bonus, 4);
  await guideTo(bonus, 'Spell the bonus word for big bonus points.');
  await introNext();

  // 7. stashes and coins
  const book = $('[data-action="log"]').getBoundingClientRect();
  spot(book, 6);
  await guideTo(book, 'Themed words, like dog breeds or fruit, fill your stashes and earn coins. Peek at them here.');
  await introNext();

  // 8. reshuffle (back home in the card)
  const card = $('.mascot-card').getBoundingClientRect();
  spot(card, 4);
  await guideTo(card, "Stuck? Tap me to reshuffle. I'll ask first, and sparks rush in!");
  g.react('wave', 1600);
  await introNext();

  spot(null);
  g.react('happy', 1400);
  await guideTo(null, "That's it! Go long, and keep the sparks off the floor.", 500);
  finger().classList.remove('show');
  await introNext(`${TAP} to start playing ›`);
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

// During the intro: a tap, click, Enter or Space moves on to the next step (when Sprocket is
// waiting); the Skip intro button or Esc ends it.
function skipIntro() {
  if (!intro || intro.skipped) return;
  intro.skipped = true;
  for (const w of [...intro.waiters]) w();
  intro.waiters.clear();
}
function onIntroInput(e) {
  if (!intro || intro.skipped) return;
  if (e.type === 'keydown') {
    if (['Shift', 'Control', 'Alt', 'Meta', 'Tab'].includes(e.key)) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Escape') skipIntro();
    else if (['Enter', ' ', 'ArrowRight'].includes(e.key) && intro.next) intro.next();
    return;
  }
  e.preventDefault();
  e.stopPropagation();
  if (e.target.closest && e.target.closest('.tut-pill')) skipIntro();
  else if (intro.next) intro.next();
}

async function runIntro() {
  const introT0 = performance.now();
  intro = { skipped: false, waiters: new Set() };
  closeOverlay();
  show('game');
  for (const el of tileEls.values()) el.remove();
  tileEls.clear();
  const ids = introBoard();
  game.listener = (type, data) => { if (type === 'fry') { pendingFry.push(...data); sfx.fry(); } };
  bot.setHype(35); bot.poke();
  $('#modeLabel').textContent = 'Intro';
  const pill = document.createElement('button');
  pill.className = 'tut-pill';
  pill.type = 'button';
  pill.textContent = 'Skip intro ✕';
  pill.setAttribute('aria-label', 'Skip the intro');
  document.body.append(pill);
  document.body.classList.add('intro');
  updateHUD();
  $('#modeLabel').textContent = 'Intro';
  $('#bubble').textContent = '';
  hideTip();
  renderRank();
  requestAnimationFrame(layout);
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  ['pointerdown', 'keydown'].forEach((t) => window.addEventListener(t, onIntroInput, { capture: true }));
  try {
    await introWait(600);
    await introScript(ids);
  } catch (err) {
    if (err !== SKIPPED) console.error(err);
  }
  ['pointerdown', 'keydown'].forEach((t) => window.removeEventListener(t, onIntroInput, { capture: true }));
  const skipped = intro.skipped;
  intro = null; // stays null from here: the outro must not be cancellable
  pill.classList.add('out');
  finger().classList.remove('show');
  introCharge = null; tickCombo();
  await guideEnd();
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
  journal.track('intro', { how: skipped ? 'skipped' : 'watched', sec: (performance.now() - introT0) / 1000 });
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
  const res = game.submit(game.now);
  if (!res) {
    sfx.invalid();
    const bar = $('#wordBar');
    bar.classList.remove('shake'); void bar.offsetWidth; bar.classList.add('shake');
    mood('confused', 1100);
    journal.track('invalid');
    announce('Not a word');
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
  // coins: long words, bonus words, new stash words and overdrive (score milestones come by event)
  const stashNew = res.extras.filter((e) => e.points === 50).length;
  earn((res.word.length >= 7 ? 2 : res.word.length >= 5 ? 1 : 0) + (res.bonusWord ? 10 : 0) + stashNew * 5 + (res.burst ? 5 : 0));
  if (stashNew) for (const h of game.hoardIndex.get(res.word) || []) checkReward(h);
  journal.track('word', { len: res.word.length, input: inputMode, sparks: sparksUsed, gems: res.gems, score: game.score });
  if (res.bonusWord) journal.track('bonus');
  inputMode = 'tap';
  settings.turns = (settings.turns || 0) + 1;
  store.set('settings', settings);
  clearHint(true);
  for (const el of board.querySelectorAll('.tip-label')) el.remove();
  hideTip();
  const doubled = res.doubled || 0;
  journal.track('chain', { chain: res.chain });
  tickCombo();

  // fx
  sfx.word(res.word.length);
  for (const s of spots) sparks(s.xy[0], s.xy[1], KIND_COLOR[s.kind], res.word.length >= 6 ? 10 : 6);
  const wb = $('#wordBar').getBoundingClientRect();
  floatText('+' + fmt(res.points), wb.left + wb.width / 2, wb.top + wb.height / 2, res.extras.length ? '#8ef4d3' : undefined);
  if (stashNew) setTimeout(() => floatText(`+${stashNew * 5} 🪙`, wb.left + wb.width / 2, wb.top - 10, '#ffd76a'), 300);
  res.extras.forEach((e, i) => setTimeout(() => toast(`${e.label}  +${fmt(e.points)}`, e.label.includes('complete') || e.label.startsWith('Bonus') ? 'gold' : 'good'), 150 + i * 220));
  const sc = $('#score'); sc.classList.remove('bump'); void sc.offsetWidth; sc.classList.add('bump');
  if (doubled) {
    setTimeout(() => floatText(`×2  +${fmt(doubled)}`, wb.left + wb.width / 2, wb.top + wb.height / 2 - 26, '#bff6ff'), 180);
  } else if (res.chain >= 2 && !res.burst) {
    const br = $('#battery').getBoundingClientRect();
    floatText(`Chain ×${res.chain}`, br.left + br.width / 2, br.top, '#9dffea');
    sfx.charge(res.chain);
  }
  bumpBattery();
  if (res.burst) setTimeout(() => overdriveFx(res.burst), 260);

  // Sprocket's reaction scales with how well you're doing.
  const n = res.word.length;
  streak = n >= 5 ? streak + 1 : 0;
  shortStreak = n === 3 ? shortStreak + 1 : 0;
  bot.addHype((n <= 3 ? -8 : n === 4 ? 2 : n === 5 ? 9 : n === 6 ? 15 : n === 7 ? 24 : 36) + (res.bonusWord ? 25 : 0) + (sparksUsed ? 6 : 0) + (streak >= 3 ? 5 : 0));
  if (res.bonusWord) { mood('love', 2000); say('bonus'); }
  else if (n >= 8 || res.points >= 1000) { mood('ecstatic', 1700); say('epic'); }
  else if (n >= 6) { mood('happy', 1500); say(bot.hype >= 80 ? 'onfire' : 'great'); }
  else if (res.chain >= 3 && !combo.over && !res.burst) { mood('charged', 1200); say('chargeUp'); }
  else if (streak >= 3) { mood('happy', 1200); say(undefined, `${streak} long words in a row! ${pick(QUIPS.streak)}`); }
  else if (sparksUsed) { mood('happy', 1100); say('grounded'); }
  else if (n === 5) { mood('impressed', 1000); if (Math.random() < 0.5) say('good'); }
  else if (shortStreak >= 3) { mood('meh', 1500); say('shortStreak'); }
  else if (n === 3) { mood('meh', 700); if (Math.random() < 0.3) say('short'); }
  else { mood('pumped', 700); if (Math.random() < 0.3) say('ok'); }

  lastKey = '';
  announce(`${res.word}, ${res.points + doubled} points. Score ${game.score}.`);
  if (res.burst) announce(`Overdrive! ${res.burst} bonus points, double points for ${COMBO.overdriveSec} seconds.`);
  // now and then, what the word means (shown after the reaction quip has had its moment)
  const g0 = game;
  definer.word(res.word).then((d) => {
    if (!d || game !== g0 || game.over) return;
    setTimeout(() => { if (game === g0 && !game.over) say(undefined, `📖 ${d.word.toUpperCase()}: ${d.text}`, 6000); }, 900);
  });
  render();
  updateHUD();
  syncScore();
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
  game.scramble(game.now);
  clearHint(true);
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
      if (!settings.sparkTip && !intro) { settings.sparkTip = true; store.set('settings', settings); setTimeout(() => sparkTip(data.id), 650); }
      else if (Math.random() < 0.5) say('spark');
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
      earn(3);
      journal.track('level', { level: data });
      levelUpBg(data);
      setTimeout(() => sfx.levelUp(), 200);
      toast(`Level ${data}!`, 'gold');
      announce(`Level ${data}`);
      say('level');
      mood('dance', 2200);
      break;
    case 'stashUnlocked':
      journal.track('stash');
      setTimeout(() => toast(`New stash: ${data.icon} ${data.name}`, 'gold'), 600);
      break;
    case 'stashMilestone':
      earn(25);
      break;
    case 'stashComplete':
      earn(100);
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
  clearHint();
  zapRobot();
  setTimeout(() => sfx.gameOver(), 900);
  bot.setBase('sad');
  say('over');
  render();
  journal.track('zapped', { mode: game.mode, level: game.level, score: game.score, sparks: game.sparks().length });
  syncScore(true);
  earn(Math.floor(game.score / 1000));
  announce(`Game over. Final score ${game.score}, level ${game.level}.`);
  const m = stats[game.mode];
  const records = [];
  m.played++;
  if (game.score > runStart.best) records.push('score');
  if (game.level > runStart.level) records.push('level');
  m.best = Math.max(m.best, game.score);
  m.bestLevel = Math.max(m.bestLevel, game.level);
  store.del('save.' + game.mode);
  save();
  const missed = game.bestOnBoard();
  setTimeout(() => openGameOver(records, missed), 1100);
}

// ---------- combo battery (display) ----------
// The battery itself lives in the game rules (game.js COMBO and comboAt), so a leaderboard replay
// scores it exactly. This part only shows it: chest LEDs, the meter, the background, the robot.
const combo = { charge: 0, over: false, chain: 0, shown: '' };
let introCharge = null;
function resetCombo() { Object.assign(combo, { charge: 0, over: false, chain: 0, shown: '' }); renderCombo(); }

function tickCombo() {
  const wasOver = combo.over;
  if (introCharge != null) Object.assign(combo, { charge: introCharge, over: false, chain: 0 });
  else if (game && !game.over) Object.assign(combo, game.comboAt(game.now));
  else Object.assign(combo, { charge: 0, over: false, chain: 0 });
  if (wasOver && !combo.over && game && !game.over) bot.react('happy', 900);
  renderCombo();
}

function renderCombo() {
  const over = combo.over;
  const c = Math.round(combo.charge);
  const chainOn = combo.chain >= 2;
  const key = `${c}|${over}|${chainOn ? combo.chain : 0}`;
  if (key === combo.shown) return;
  combo.shown = key;
  bot.setCharge(c, over);
  const bat = $('#battery');
  bat.style.setProperty('--charge', (c / 100).toFixed(3));
  bat.classList.toggle('over', over);
  bat.classList.toggle('hot', !over && c >= 60);
  bat.setAttribute('aria-valuenow', c);
  $('#comboLabel').textContent = over ? '×2!' : chainOn ? `×${combo.chain}` : '';
  document.documentElement.style.setProperty('--combo', (over ? 1 : c / 100).toFixed(2));
  $('#bg').classList.toggle('overdrive', over);
  board.classList.toggle('overdrive', over);
  $('#boardWrap').classList.toggle('overdrive', over);
  baseMood();
}
function bumpBattery() { const b = $('#battery'); b.classList.remove('gain'); void b.offsetWidth; b.classList.add('gain'); }

// The battery just filled (the rules already added the burst): the show.
function overdriveFx(pts) {
  if (!game || game.over || !$('#game').classList.contains('active')) return;
  journal.track('overdrive');
  sfx.overdrive();
  bot.react('overdrive', 1800);
  baseMood();
  say('overdrive');
  const banner = document.createElement('div');
  banner.className = 'od-banner';
  banner.innerHTML = `<b>OVERDRIVE!</b><span>+${fmt(pts)} · double points for ${COMBO.overdriveSec}s</span>`;
  $('#fx').append(banner);
  setTimeout(() => banner.remove(), 2000);
  document.body.classList.remove('od-flash'); void document.body.offsetWidth; document.body.classList.add('od-flash');
  // the battery dumps its charge into the level bar
  const r = $('.game-mascot').getBoundingClientRect(), l = $('#levelBar').parentElement.getBoundingClientRect();
  const from = { x: r.left + r.width / 2, y: r.top + r.height * 0.72 };
  for (let i = 0; i < 3; i++) lightning(from, { x: l.left + l.width * (0.25 + i * 0.25), y: l.top + l.height / 2 }, i * 110);
  const lc = $('.level-card'); lc.classList.remove('surged'); void lc.offsetWidth; lc.classList.add('surged');
  tickCombo();
}

// ---------- reshuffle: ask first, so a stray tap on Sprocket can't wreck a board ----------
function confirmScramble() {
  const n = Math.max(1, Math.min(4, 1 + Math.floor(game.level / 3)));
  openOverlay(`
    <h2>Reshuffle the board?</h2>
    <p>Sprocket will scramble every letter. ${n === 1 ? 'A spark rushes' : `Up to ${n} sparks rush`} in${game.mode === 'classic' ? ', and it uses up your turn' : ''}.</p>
    <div class="btns"><button class="btn ghost" data-action="close">Keep my board</button><button class="btn primary" data-action="scramble-yes">Reshuffle</button></div>`);
  mood('dizzy', 900);
}

// ---------- the weekly leaderboard ----------
function syncScore(now = false) { if (game && !intro && game.ranked) lb.score(game, now); }
lb.onChange = () => { renderRank(); if (boardOpen) drawBoard(lb.data[boardOpen]); };
let boardOpen = null; // the mode shown in the open leaderboard panel, if any

function renderRank() {
  const chip = $('#rankChip');
  const b = game && !intro && lb.on ? lb.data[game.mode] : null;
  chip.hidden = !lb.on || !game || !!intro;
  if (chip.hidden) return;
  const you = b && b.you && b.you.rank;
  chip.innerHTML = you ? `🏆 <b>#${fmt(you)}</b><small> of ${fmt(b.total)} this week</small>` : '🏆 <small>This week</small>';
  chip.setAttribute('aria-label', you ? `This week's leaderboard: you're number ${you} of ${b.total}` : "This week's leaderboard");
}

function boardFrame(mode, inner) {
  const tabs = MODE_ORDER.map((m) => `<button class="btn ${m === mode ? 'primary' : 'ghost'}" data-action="board" data-mode="${m}">${MODE_NAME[m]}</button>`).join('');
  const r = untilReset();
  return `<h2>🏆 This week's leaderboard</h2><div class="btns tabs">${tabs}</div><div id="boardBody">${inner}</div>
    <p class="small">You're <b>${esc(lb.name)}</b>. Your best game this week counts. New week in ${r.left}.</p>
    <div class="btns"><button class="btn primary" data-action="close">Done</button></div>`;
}
function drawBoard(b) {
  const body = $('#boardBody');
  if (!body || !b || b.mode !== boardOpen) return;
  const row = (r) => `<tr class="${r.you ? 'you' : ''}${r.checking ? ' checking' : ''}"><td>#${fmt(r.rank)}</td><td>${esc(r.name)}${r.you ? ' (you)' : ''}</td><td>L${r.level}</td><td>${fmt(r.score)}</td></tr>`;
  const rows = b.top.map(row);
  if (b.you.rank && !b.top.some((r) => r.you)) rows.push('<tr class="gap"><td colspan="4">…</td></tr>' + row({ ...b.you, you: true }));
  body.innerHTML = b.top.length
    ? `<table class="board-table"><thead><tr><th>Place</th><th>Player</th><th>Level</th><th>Score</th></tr></thead><tbody>${rows.join('')}</tbody></table>
       <p class="small"><span class="live-dot"></span>Live · ${fmt(b.total)} player${b.total === 1 ? '' : 's'} this week.${b.you.rank ? '' : ' Make a word to get on the board!'}</p>`
    : '<p>No scores in this mode yet this week. Be the first!</p>';
}
async function openBoard(mode) {
  mode = mode || (game ? game.mode : 'action');
  syncScore(true);
  boardOpen = mode;
  openOverlay(boardFrame(mode, '<p class="small">Loading…</p>'));
  const b = await lb.fetch(mode, true);
  if ($('#overlay').hidden || boardOpen !== mode) return;
  if (!b) { $('#boardBody').innerHTML = "<p>Couldn't reach the leaderboard. Check your connection and try again.</p>"; return; }
  drawBoard(b);
}
// live: refresh the open board every 15s, the top-bar rank every 30s while playing
setInterval(() => {
  if (boardOpen && !$('#overlay').hidden && $('#boardBody')) lb.fetch(boardOpen, true);
  else { boardOpen = null; if (game && !intro && lb.on && $('#game').classList.contains('active') && !document.hidden) lb.fetch(game.mode); }
}, 15_000);

// ---------- next-step tips: nudges for new players, on the same clock as the word hints ----------
const stepState = { clock: 0, key: '' };
const ONCE_TIPS = [
  { id: 'gem', el: () => { const p = [...game.tiles()].find((q) => GEMS[q.t.kind]); return p && tileEls.get(p.t.id); }, text: 'A gem tile! Use it in a word to multiply the score.' },
  { id: 'battery', el: () => combo.charge > 0 && $('#battery'), text: 'Quick words charge my battery. Fill it for OVERDRIVE!' },
  { id: 'bonus', el: () => game.words.length >= 2 && $('.bonus-card'), text: 'Spell the bonus word for big points.' },
  { id: 'level', el: () => game.words.length >= 4 && $('.level-card'), text: 'Fill this bar to level up.' },
  { id: 'robot', el: () => game.words.length >= 6 && $('.game-mascot'), text: 'Stuck? Tap me to reshuffle the board.' },
  { id: 'board', el: () => game.words.length >= 8 && !$('#rankChip').hidden && $('#rankChip'), text: "Your place on this week's leaderboard. Tap to see the top scores." },
];
function tickSteps(dt) {
  if (stepShowing()) return;
  const sel = game.selection;
  const key = sel.join(',');
  if (key !== stepState.key) { stepState.key = key; stepState.clock = 0; }
  stepState.clock += dt;
  const d = hintDelay();
  if (sel.length) {
    if (d == null || stepState.clock < d) return;
    stepState.clock = -1e9; // once per selection
    if (game.isValid(game.currentWord())) step($('#submitBtn'), "That's a word! Tap Submit, or tap the last letter again.");
    else if (sel.length >= 3) step($('#wordBar'), 'Not a word yet. Add letters, or tap Clear.');
    return;
  }
  if (stepState.clock < (d ?? 8)) return;
  const seen = settings.tipsSeen || (settings.tipsSeen = {});
  for (const t of ONCE_TIPS) {
    if (seen[t.id]) continue;
    const el = t.el();
    if (!el) continue;
    seen[t.id] = 1;
    store.set('settings', settings);
    step(el, t.text);
    stepState.clock = 0;
    return;
  }
}

// ---------- the first spark: Sprocket points it out ----------
function sparkTip(id) {
  if (!game || game.over) return;
  const p = game.find(id);
  if (!p) return;
  const el = tileEls.get(id);
  if (el) {
    addFx(el, 'tip', 7000);
    const label = document.createElement('div');
    label.className = 'tip-label';
    label.textContent = 'Spark!';
    el.append(label);
    setTimeout(() => label.remove(), 7000);
  }
  bot.glance(tileScreenPoint(p), 4500);
  mood('alarm', 1300);
  say(undefined, "See that ⚡ spark? Each turn it burns the tile below it and sinks. If it hits the bottom, it zaps me and it's game over! Use it in a word to clear it.", 8000);
  if (game.mode === 'action') tipFreeze = performance.now() + 4500;
}

// ---------- hints for new players ----------
// If a turn drags on, Sprocket lights up a word: after 5s for the first two words a player ever
// makes, 10s up to their 5th, 30s up to their 10th, and never after that.
const hintDelay = () => { const n = settings.turns || 0; return n < 2 ? 5 : n < 5 ? 10 : n < 10 ? 30 : null; };
function tickHint(dt) {
  if (hint.ids || intro || stepShowing()) return;
  const limit = hintDelay();
  if (limit == null) return;
  hint.clock += dt;
  if (hint.clock >= limit) showHint();
}
// A word to suggest: one that uses a spark on the bottom if there is one, otherwise an
// easy-to-see 4-5 letter word.
function findHint() {
  const found = [];
  const visit = (c, r, path, str) => {
    if (str.length >= 3 && dict.has(str)) found.push(path.slice());
    if (str.length >= 6 || !dict.hasPrefix(str) || found.length > 600) return;
    for (const [nc, nr] of neighbors(c, r)) {
      const t = game.cols[nc][nr];
      if (path.includes(t.id)) continue;
      path.push(t.id); visit(nc, nr, path, str + t.ch); path.pop();
    }
  };
  for (const { t, c, r } of game.tiles()) visit(c, r, [t.id], t.ch);
  if (!found.length) return null;
  const hot = game.sparks().filter((p) => p.t.warned).map((p) => p.t.id);
  const withHot = found.filter((p) => p.some((id) => hot.includes(id)));
  const comfy = found.filter((p) => p.length >= 4 && p.length <= 5);
  return pick(withHot.length ? withHot : comfy.length ? comfy : found);
}
function showHint() {
  hint.clock = 0;
  const path = findHint();
  if (!path) return;
  hint.ids = path;
  journal.track('hint');
  say(undefined, (settings.turns || 0) < 2
    ? 'Psst! Tap the glowing tiles in order, then tap the last one again.'
    : pick(QUIPS.hint), 6000);
  bot.glance(tileScreenPoint(game.find(path[0])), 1500);
  render();
}
function clearHint(silent) {
  hint.clock = 0;
  if (!hint.ids) return;
  hint.ids = null;
  if (!silent && game) render();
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
let stepAcc = 0;
function loop(ts) {
  requestAnimationFrame(loop);
  const dt = lastTs ? Math.min(0.1, (ts - lastTs) / 1000) : 0;
  lastTs = ts;
  bot.allowBored = canPlay();
  bot.tick(ts);
  menuBot.tick(ts);
  journal.tick(dt, canPlay() && !paused);
  lb.tick();
  const live = canPlay() && !paused;
  if (live && game.mode !== 'action') game.advance(dt);
  if (live || intro) tickCombo();
  if (live) { tickSteps(dt); tickHint(dt); }
  if (guide.bot) guide.bot.tick(ts);
  if (!game || game.mode !== 'action' || game.over || paused || !canPlay() || ts < tipFreeze) return;
  // fixed steps, so a replay of this game comes out exactly the same
  stepAcc = Math.min(stepAcc + dt, 1);
  let changed = false;
  while (stepAcc >= STEP && !game.over) { stepAcc -= STEP; if (game.tick()) changed = true; }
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
window.addEventListener('pagehide', () => { save(); journal.stop(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) journal.stop(); });
window.addEventListener('error', (e) => journal.track('error', { msg: e.message, where: e.filename ? e.filename.split('/').pop() + ':' + e.lineno : '' }));
window.addEventListener('unhandledrejection', (e) => {
  const r = e.reason;
  const at = /([a-z]{2,12}\.js):(\d+)/.exec((r && r.stack) || '');
  journal.track('error', { msg: 'unhandled: ' + ((r && r.message) || String(r)), where: at ? at[0] : '' });
});
// Refit the board whenever its space changes, not just on window resizes: Safari's "Shared with
// You" banner, the address bar and on-screen keyboards shrink the page without a resize event.
let layoutQueued = false;
const relayout = () => { if (layoutQueued) return; layoutQueued = true; requestAnimationFrame(() => { layoutQueued = false; layout(); }); };
window.addEventListener('resize', relayout);
window.visualViewport?.addEventListener('resize', relayout);
if (window.ResizeObserver) new ResizeObserver(relayout).observe($('#boardWrap'));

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
      <div class="stat coin-stat"><span>Coins earned</span><b>🪙 ${fmt(gameCoins)}</b></div>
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
      <li><b>Challenge:</b> sparks drop and surge on a clock, and you have 10 seconds once one reaches the bottom.</li>
      <li><b>Endless:</b> no clock. Sparks move once per word, and a spark on the bottom must go in your very next word.</li>
    </ul>
    <h3>The combo battery</h3>
    <p>Make words quickly, one after another, to charge Sprocket's battery (its chest lights and the meter under it). Each quick word in a chain charges it more. The charge holds for a moment after each word, then burns off. Fill it to set off <b>OVERDRIVE</b>: a big burst of points toward the next level, then double points for ${COMBO.overdriveSec} seconds.</p>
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
${MODE_ORDER.map((m) => `
    <h3>${MODE_NAME[m]}</h3>
    <div class="stat-grid">
      <div class="stat"><span>Games</span><b>${s[m].played}</b></div>
      <div class="stat"><span>Best score</span><b>${fmt(s[m].best)}</b></div>
      <div class="stat"><span>Best level</span><b>${s[m].bestLevel}</b></div>
    </div>`).join('')}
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
    <h3>Sharing</h3>
    <p class="small">Vowel Play shares anonymous play stats to help make the game better. Never your name or your words. <a href="stats/" target="_blank" rel="noopener">See the stats</a>.</p>
    <div class="report-row">
      <button class="btn ghost" data-action="telemetry-toggle">Share play data: <b>${journal.on ? 'On' : 'Off'}</b></button>
      ${COLLECTOR_BASE ? `<button class="btn ghost" data-action="board-toggle" data-tip="Show your best score this week on the weekly leaderboard, as ${esc(lb.name)}">Weekly leaderboard: <b>${settings.board === false ? 'Off' : 'On'}</b></button>` : ''}
    </div>
    <div class="btns"><button class="btn ghost" data-action="reset-stats" data-tip="Zero your records. Stashes and saved games are kept.">Reset stats</button><button class="btn ghost danger" data-action="reset-all" data-tip="Start over completely, as if playing for the first time">Reset all progress</button></div>
    <div class="btns"><button class="btn primary" data-action="close">Done</button></div>`);
}

// ---------- stashes ----------
const stashGot = (h) => (hoardProgress[h.id] || []).length;
const rewardOf = (h) => Object.values(ITEMS).find((i) => i.reward === h.id);
// What filling more of a stash earns next, in a few words.
function nextReward(h) {
  const n = stashGot(h), item = rewardOf(h);
  if (item && !owns(item.id)) return `🎁 ${item.name} at ${rewardNeed(h)}`;
  if (n < h.words.length) return `+250 at ${Math.min(h.words.length, (Math.floor(n / 10) + 1) * 10)}`;
  return 'Complete!';
}
// back: where the Back button goes ('log' while playing, else the stash list)
function openStashes(focus, back = '') {
  if (!hoards.length) return;
  if (focus) {
    const h = hoards.find((x) => x.id === focus);
    const got = new Set(hoardProgress[h.id] || []);
    const item = rewardOf(h);
    openOverlay(`
      <h2>${h.icon} ${esc(h.name)}</h2>
      <p>${got.size} of ${h.words.length} found${item ? ` · ${owns(item.id) ? `🎁 ${esc(item.name)} unlocked` : `find ${rewardNeed(h)} for 🎁 <b>${esc(item.name)}</b>`}` : ''}.
        Every new one is +50, every 10 is +250, and finishing it is +2,000.</p>
      <div class="stash-words">${[...h.words].sort((a, b) => got.has(b) - got.has(a)).map((w) => `<span class="${got.has(w) ? 'got' : ''}">${esc(w)}</span>`).join('')}</div>
      <div class="btns"><button class="btn ghost" data-action="${back === 'log' ? 'log-stashes' : 'stashes'}">Back</button><button class="btn primary" data-action="close">Done</button></div>`);
    return;
  }
  const order = [...hoards].sort((a, b) => (stashGot(b) > 0) - (stashGot(a) > 0));
  const cards = order.map((h) => {
    const n = stashGot(h);
    const locked = n === 0;
    const done = n === h.words.length;
    return `<button class="stash${locked ? ' locked' : ''}${done ? ' done' : ''}" ${locked ? 'disabled' : `data-action="stash" data-id="${h.id}"`}>
      <span class="icon">${h.icon}</span>
      <b>${esc(h.name)}</b>
      <span class="small">${locked ? 'Spell one to open it' : `${n} / ${h.words.length}`}</span>
      <div class="bar"><div style="width:${(n / h.words.length) * 100}%"></div></div>
      ${locked ? '' : `<span class="small reward">${esc(nextReward(h))}</span>`}
    </button>`;
  }).join('');
  const open = hoards.filter((h) => stashGot(h) > 0).length;
  openOverlay(`
    <h2>Stashes</h2>
    <p>Spell themed words in any game to fill these up. ${open} of ${hoards.length} open.</p>
    <div class="stash-grid">${cards}</div>
    <div class="btns"><button class="btn primary" data-action="close">Done</button></div>`);
}

// A missing word from this stash that's on the board right now (for a sniff), or null.
function stashWordOnBoard(h) {
  if (!game || game.over) return null;
  const got = new Set(hoardProgress[h.id] || []);
  for (const w of h.words) {
    if (got.has(w)) continue;
    const path = game.findPath(w);
    if (path) return { word: w, path };
  }
  return null;
}

// ---------- in a game: your words, and a quick look at your stashes ----------
function openLog(tab = 'words') {
  const tabs = `<div class="seg" role="tablist">
      <button role="tab" class="${tab === 'words' ? 'on' : ''}" aria-selected="${tab === 'words'}" data-action="log">Words</button>
      <button role="tab" class="${tab === 'stashes' ? 'on' : ''}" aria-selected="${tab === 'stashes'}" data-action="log-stashes">Stashes</button>
    </div>`;
  let body;
  if (tab === 'words') {
    const list = game ? game.words.slice().reverse() : [];
    body = list.length
      ? `<p class="small">Tap a word to see what it means.</p><ol class="log-words">${list.map((w) => {
          const icons = (game.hoardIndex.get(w.word) || []).map((h) => h.icon).join('');
          return `<li><button class="log-word" data-action="define" data-word="${esc(w.word)}" aria-expanded="false"><span>${esc(w.word)}${icons ? ` <i>${icons}</i>` : ''}</span><span>${fmt(w.points)}</span></button><p class="def" hidden></p></li>`;
        }).join('')}</ol>`
      : '<p>No words yet this game. Your words will show up here.</p>';
  } else {
    const open = hoards.filter((h) => stashGot(h) > 0).sort((a, b) => stashGot(b) / b.words.length - stashGot(a) / a.words.length);
    const rows = open.map((h) => {
      const n = stashGot(h), done = n === h.words.length;
      const sniff = !done && wallet.coins >= SNIFF_COST && stashWordOnBoard(h);
      return `<li class="log-stash">
        <button class="ls-main" data-action="log-stash" data-id="${h.id}"><span class="icon">${h.icon}</span><span><b>${esc(h.name)}</b><span class="small">${n} / ${h.words.length} · ${esc(nextReward(h))}</span></span></button>
        ${sniff ? `<button class="btn ghost sniff" data-action="sniff" data-id="${h.id}" data-tip="One of these is on the board right now. Sprocket will point it out.">👃 Sniff · ${SNIFF_COST} 🪙</button>` : ''}
      </li>`;
    }).join('');
    const closed = hoards.length - open.length;
    body = `${open.length ? `<p class="small">👃 Sniff shows a word from that stash that's on the board right now.</p><ul class="log-stashes">${rows}</ul>` : '<p>No stashes open yet. Spell a themed word, like a dog breed or a fruit, to open one.</p>'}
      ${closed ? `<p class="small">${closed} more stash${closed === 1 ? '' : 'es'} to discover.</p>` : ''}`;
  }
  openOverlay(`
    <h2>This game</h2>
    <p class="coins-line">🪙 <b>${fmt(wallet.coins)}</b> coins${gameCoins ? ` · +${fmt(gameCoins)} this game` : ''}</p>
    ${tabs}
    <div class="log-body">${body}</div>
    <div class="btns"><button class="btn primary" data-action="close">Back to the game</button></div>`);
}

async function showDefinition(btn) {
  const def = btn.nextElementSibling;
  const open = btn.getAttribute('aria-expanded') === 'true';
  btn.setAttribute('aria-expanded', String(!open));
  def.hidden = open;
  if (open || def.dataset.done) return;
  def.textContent = 'Looking it up…';
  const text = await definer.define(btn.dataset.word);
  def.textContent = text || "Sprocket couldn't find a definition for this one.";
  if (text) def.dataset.done = '1';
}

function sniff(id) {
  const h = hoards.find((x) => x.id === id);
  const found = h && stashWordOnBoard(h);
  if (!found || wallet.coins < SNIFF_COST || !canPlayIgnoringOverlay()) return;
  wallet.coins -= SNIFF_COST;
  saveWallet();
  closeOverlay();
  game.selection = [];
  hint.clock = 0;
  hint.ids = found.path;
  bot.glance(tileScreenPoint(game.find(found.path[0])), 1500);
  mood('excited', 1200);
  say(undefined, `Sniff sniff… there's a ${h.icon} hiding in the glowing tiles!`, 5000);
  render();
}
const canPlayIgnoringOverlay = () => !intro && !busy && game && !game.over;

// ---------- the shop: avatars, outfits and themes ----------
let previewN = 0;
const preview = (look) => robotSVG(look).replace(/rb(Metal|Thrust|Screen)/g, (m) => m + 'p' + (++previewN));
function itemState(it) {
  const wearing = it.kind === 'avatar' ? wallet.look.avatar === it.id : it.kind === 'theme' ? wallet.theme === it.id : wallet.look[it.slot] === it.id;
  if (owns(it.id)) return { label: wearing ? (it.kind === 'outfit' ? 'Take off' : 'Using') : it.kind === 'theme' ? 'Use' : 'Wear', action: 'wear', wearing };
  if (it.reward) { const h = hoards.find((x) => x.id === it.reward); return { label: h ? `${h.icon} Find ${rewardNeed(h)} in ${h.name}` : 'Locked', locked: true }; }
  return { label: `🪙 ${fmt(it.price)}`, action: 'buy', short: wallet.coins < it.price };
}
const SHOP_TABS = [['avatar', 'Avatars'], ['hat', 'Hats'], ['face', 'Faces'], ['neck', 'Necks'], ['theme', 'Themes']];
function openShop(tab = 'avatar') {
  const items = Object.values(ITEMS).filter((i) => (tab === 'avatar' || tab === 'theme' ? i.kind === tab : i.kind === 'outfit' && i.slot === tab));
  const cards = items.map((it) => {
    const st = itemState(it);
    const pic = it.kind === 'theme'
      ? `<span class="swatch" style="--a:${it.accent};--h:${it.base}"></span>`
      : `<span class="mini">${preview(it.kind === 'avatar' ? { ...wallet.look, avatar: it.id } : { ...wallet.look, [it.slot]: it.id })}</span>`;
    return `<div class="shop-item${st.wearing ? ' wearing' : ''}${st.locked ? ' locked' : ''}">
      ${pic}<b>${esc(it.name)}</b>${it.blurb ? `<span class="small">${esc(it.blurb)}</span>` : ''}
      <button class="btn ${st.action === 'buy' ? 'primary' : 'ghost'} small-btn" ${st.action && !(st.wearing && it.kind !== 'outfit') ? `data-action="shop-${st.action}" data-id="${it.id}"` : 'disabled'} ${st.short ? 'disabled' : ''}>${esc(st.label)}</button>
    </div>`;
  }).join('');
  openOverlay(`
    <h2>Shop</h2>
    <p class="coins-line">🪙 <b>${fmt(wallet.coins)}</b> coins · earn more with long words, stash finds, level-ups and bonus words.</p>
    <div class="seg" role="tablist">${SHOP_TABS.map(([k, n]) => `<button role="tab" class="${k === tab ? 'on' : ''}" aria-selected="${k === tab}" data-action="shop" data-tab="${k}">${n}</button>`).join('')}</div>
    <div class="shop-grid">${cards}</div>
    <div class="btns"><button class="btn primary" data-action="close">Done</button></div>`);
  $('#overlay').dataset.shop = tab;
}
function shopAct(kind, id) {
  const it = ITEMS[id];
  if (!it) return;
  if (kind === 'buy') {
    if (owns(id) || it.reward || wallet.coins < it.price) return;
    wallet.coins -= it.price;
    grant(id);
    sfx.levelUp();
    journal.track('ui', { k: 'buy' });
  }
  if (!owns(id)) return;
  if (it.kind === 'avatar') wallet.look.avatar = id;
  else if (it.kind === 'theme') wallet.theme = id;
  else wallet.look[it.slot] = kind === 'wear' && wallet.look[it.slot] === id ? '' : id; // tap again to take it off
  saveWallet();
  dress(wallet.look);
  setLevelLook(game && $('#game').classList.contains('active') ? game.level : 1);
  menuBot.react('love', 1400);
  openShop($('#overlay').dataset.shop || 'avatar');
}

// ---------- buttons ----------
const UI_TRACKED = new Set(['stats', 'stashes', 'stash', 'howto', 'pause', 'sound', 'replay-intro', 'restart', 'menu', 'reset-stats', 'shop', 'log']);
document.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-action]');
  if (!btn) return;
  sfx.ensure();
  const a = btn.dataset.action;
  if (UI_TRACKED.has(a)) journal.track('ui', { k: a });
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
    case 'log': if (game && !game.over) openLog('words'); break;
    case 'log-stashes': if (game) openLog('stashes'); break;
    case 'log-stash': openStashes(btn.dataset.id, 'log'); break;
    case 'define': showDefinition(btn); break;
    case 'sniff': journal.track('ui', { k: 'sniff' }); sniff(btn.dataset.id); break;
    case 'shop': openShop(btn.dataset.tab); break;
    case 'shop-buy': shopAct('buy', btn.dataset.id); break;
    case 'shop-wear': shopAct('wear', btn.dataset.id); break;
    case 'close': closeOverlay(); break;
    case 'pause': if (game && !game.over) openPause(); break;
    case 'submit': submit(); break;
    case 'clear': clearSelection(); break;
    case 'scramble': if (canPlay()) confirmScramble(); break;
    case 'scramble-yes': closeOverlay(); scramble(); break;
    case 'board': openBoard(btn.dataset.mode); break;
    case 'board-toggle':
      settings.board = settings.board === false;
      store.set('settings', settings);
      if (settings.board === false) lb.clear();
      renderRank();
      openStats();
      break;
    case 'menu': save(); closeOverlay(); show('menu'); break;
    case 'restart': if (confirm('Abandon this game and start over?')) startGame(game.mode, false, 'restart'); break;
    case 'reset-all':
      openOverlay(`
        <h2>Reset all progress?</h2>
        <p>This starts Vowel Play over on this device, as if you'd never played:</p>
        <ul>
          <li>all your stats and records</li>
          <li>every stash you've collected</li>
          <li>your coins, and everything you've unlocked</li>
          <li>your saved Challenge and Endless games</li>
          <li>the intro and Sprocket's tips (they'll show again)</li>
        </ul>
        <p class="small">Your sound settings stay. This can't be undone.</p>
        <div class="btns"><button class="btn ghost" data-action="stats">Keep my progress</button><button class="btn primary danger" data-action="reset-all-yes">Reset everything</button></div>`);
      break;
    case 'reset-all-yes': {
      resetting = true;
      for (const k of ['stats', 'hoards', 'save.classic', 'save.action', 'games', 'defsSeen', 'wallet']) store.del(k);
      const keep = { sound: settings.sound, reports: settings.reports, board: settings.board };
      store.set('settings', Object.fromEntries(Object.entries(keep).filter(([, v]) => v !== undefined)));
      journal.track('ui', { k: 'reset-all' });
      journal.stop();
      location.reload();
      break;
    }
    case 'reset-stats':
      if (confirm('Reset all stats? Stash progress is kept.')) { Object.assign(stats, freshStats()); save(); openStats(); }
      break;
    case 'telemetry-toggle':
      if (journal.on) { journal.track('ui', { k: a }); journal.stop(); settings.reports = false; journal.clear(); }
      else { settings.reports = true; journal.sessionStart(); journal.track('ui', { k: a }); }
      store.set('settings', settings);
      openStats();
      break;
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
Object.defineProperty(window, "vowelPlay", { get: () => ({ game, stats, render, submit, bot, journal, combo, hint, settings, overdriveFx, wallet, hoardProgress, hoards: () => hoards }) });

