/* The play-data collector for Vowel Play.

   POST /e          { r: [record, ...] } from the game. Each record is cleaned against
                    analytics/schema.js and stored (or replaces its older copy). Sent as text/plain
                    so browsers don't need a preflight, and so navigator.sendBeacon works.
   GET  /export?day=YYYY-MM-DD
                    Every record that last changed on that UTC day, one JSON object per line, with
                    player, session and record ids swapped for stand-ins (the export goes into a
                    public repo). Needs "Authorization: Bearer <EXPORT_TOKEN>".
   POST /score      { pid, gid, mode, v, seed, hoards, log, score, level } from the game: a whole
                    game. Its player sees it on the board at once, marked as being checked;
                    everyone else sees it once the replay check passes it.
   GET  /pending    (token) Games waiting for the replay check (tools/verify-runs.mjs). ?count=1 counts.
   POST /verdict    (token) The check's results; passed games go on the board.
   GET  /board?mode=classic|action&pid=...
                    This week's top 10 for that mode (Monday to Monday, UTC; names are made from
                    ids, see public/js/names.js), plus where this player stands.
   GET  /           A health check.

   Stored per record: what the game sent (after cleaning), the country the request came from
   (Cloudflare works it out from the network), and when it arrived. Never the IP address, never
   the user agent string, never cookies. Rate limits look at the address in memory only.
   The full contract (for the web game and any future app) is docs/backend.md. */
import { clean } from '../../analytics/schema.js';
import { playerName } from '../../public/js/names.js';
import { levelTarget } from '../../public/js/game.js';

const MAX_BODY = 64 * 1024;
const MAX_RECORDS = 30;
const KEEP_DAYS = 120;

function allowedOrigin(origin, env) {
  if (!origin) return null;
  const list = String(env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (list.includes(origin)) return origin;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return origin;
  return null;
}

// Sent with every response.
const BASE_HEADERS = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store' };
const cors = (origin) => (origin ? {
  'Access-Control-Allow-Origin': origin,
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'content-type',
  'Access-Control-Max-Age': '86400',
  Vary: 'Origin',
} : {});

// ---------- rate limits ----------
// Token buckets kept in this worker's memory only (nothing is written down). Each Cloudflare
// location runs its own copy, so this stops floods from one place rather than counting exactly;
// the database caps further down are the hard backstop. Generous, since a school or office can
// share one address.
const LIMITS = {
  e:     { every: 1, burst: 60 },  // play data: about one send a second, bursts of 60
  score: { every: 3, burst: 20 },  // games for the board (the game sends at most every 20s)
  board: { every: 1, burst: 40 },
  pid:   { every: 8, burst: 8 },   // games for the board, per player
};
const buckets = new Map();
function allow(kind, key) {
  const L = LIMITS[kind], now = Date.now() / 1000, id = kind + ':' + key;
  let b = buckets.get(id);
  if (!b) {
    if (buckets.size > 20000) buckets.clear();
    b = { n: L.burst, at: now };
    buckets.set(id, b);
  }
  b.n = Math.min(L.burst, b.n + (now - b.at) / L.every);
  b.at = now;
  if (b.n < 1) return false;
  b.n -= 1;
  return true;
}
const addr = (req) => req.headers.get('cf-connecting-ip') || 'local';
const busy = (headers, secs = 30) => new Response('slow down', { status: 429, headers: { ...headers, 'Retry-After': String(secs) } });

function sameSecret(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

const UPSERT = `INSERT INTO rec (k, t, pid, day, updated, body) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
  ON CONFLICT (k) DO UPDATE SET day = excluded.day, updated = excluded.updated, body = excluded.body
  WHERE rec.pid = excluded.pid AND rec.t = excluded.t`;

async function collect(req, env, origin) {
  const headers = cors(origin);
  if (!origin) return new Response('origin not allowed', { status: 403 });
  if (!allow('e', addr(req))) return busy(headers);
  const len = +req.headers.get('content-length') || 0;
  if (len > MAX_BODY) return new Response('too large', { status: 413, headers });
  const text = await req.text();
  if (text.length > MAX_BODY) return new Response('too large', { status: 413, headers });
  let body;
  try { body = JSON.parse(text); } catch { return new Response('bad json', { status: 400, headers }); }
  const raw = Array.isArray(body?.r) ? body.r.slice(0, MAX_RECORDS) : [];
  const now = Date.now();
  const day = new Date(now).toISOString().slice(0, 10);
  const cc = /^[A-Z]{2}$/.test(req.cf?.country || '') ? req.cf.country : undefined;
  const stmts = [];
  for (const r of raw) {
    const c = clean(r);
    if (!c) continue;
    if (cc) c.cc = cc;
    stmts.push(env.DB.prepare(UPSERT).bind(c.k, c.t, c.pid, day, now, JSON.stringify(c)));
  }
  if (stmts.length) await env.DB.batch(stmts);
  return new Response(null, { status: 204, headers });
}

const ID = /^[a-z0-9]{6,20}$/;
const GID = /^[a-z0-9]{6,20}-[a-z0-9]{1,8}$/;
const BUILD = /^([0-9a-f]{8}|dev)$/;
const MODES = ['classic', 'action'];
const MAX_SCORE = 50_000_000;
const MAX_RUN = 256 * 1024;
const MAX_WAITING = 5000;      // games waiting for the check, all players together
const MAX_WAITING_EACH = 6;    // ...and per player
// Points can only come from words, and the level follows from the score exactly (each level
// needs levelTarget(level) more points). An expert bot averages under 1,000 points a word and
// tops out near 3,300 for one word, so this ceiling is generous; it only turns away the absurd.
function plausible(score, level, words) {
  let need = 0;
  for (let l = 1; l < level; l++) need += levelTarget(l);
  if (score < need || score >= need + levelTarget(level)) return false;
  return score <= words * (12000 + levelTarget(level)) + 20000;
}
// The leaderboard runs by the week: Monday 00:00 UTC to the next Monday. A week is named by the
// date of its Monday.
function weekOf(ms = Date.now()) {
  const d = new Date(ms);
  const back = (d.getUTCDay() + 6) % 7; // days since Monday
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - back)).toISOString().slice(0, 10);
}

// A game for the leaderboard. It shows on the board right away, marked as being checked, until
// the replay check (every few minutes) passes it or throws it out.
async function postScore(req, env, origin) {
  const headers = cors(origin);
  if (!origin) return new Response('origin not allowed', { status: 403 });
  if (!allow('score', addr(req))) return busy(headers);
  if (+req.headers.get('content-length') > MAX_RUN) return new Response('too large', { status: 413, headers });
  const text = await req.text();
  if (text.length > MAX_RUN) return new Response('too large', { status: 413, headers });
  let b;
  try { b = JSON.parse(text); } catch { return new Response('bad json', { status: 400, headers }); }
  const score = Math.round(+b?.score), level = Math.round(+b?.level);
  const ok = ID.test(b?.pid || '') && GID.test(b?.gid || '') && b.gid.startsWith(b.pid + '-') && MODES.includes(b?.mode)
    && BUILD.test(b?.v || '') && Number.isInteger(b?.seed) && Array.isArray(b?.log) && b.log.length <= 5000
    && b.hoards && typeof b.hoards === 'object' && score > 0 && score <= MAX_SCORE && level >= 1 && level <= 500;
  if (!ok) return new Response('bad run', { status: 400, headers });
  if (!b.log.every((e) => Array.isArray(e) && (e[0] === 'w' || e[0] === 's') && typeof e[1] === 'number')) return new Response('bad run', { status: 400, headers });
  if (!plausible(score, level, b.log.filter((e) => e[0] === 'w').length)) return new Response('bad run', { status: 400, headers });
  if (!allow('pid', b.pid)) return busy(headers);
  const load = await env.DB.prepare(`SELECT (SELECT COUNT(*) FROM runs WHERE status = 'pending') AS waiting,
    (SELECT COUNT(*) FROM runs WHERE status = 'pending' AND pid = ?1 AND gid != ?2) AS mine`).bind(b.pid, b.gid).first();
  if (load.mine >= MAX_WAITING_EACH) return busy(headers, 300);
  if (load.waiting >= MAX_WAITING) return new Response('busy', { status: 503, headers: { ...headers, 'Retry-After': '600' } });
  const run = JSON.stringify({ seed: b.seed, mode: b.mode, v: b.v, hoards: b.hoards, log: b.log, score, level });
  await env.DB.prepare(`INSERT INTO runs (gid, pid, week, mode, score, level, v, body, status, updated) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'pending', ?9)
    ON CONFLICT (gid) DO UPDATE SET week = excluded.week, score = excluded.score, level = excluded.level, v = excluded.v, body = excluded.body,
      status = 'pending', reason = NULL, updated = excluded.updated
    WHERE excluded.score > runs.score AND runs.pid = excluded.pid AND runs.status != 'bad'`)
    .bind(b.gid, b.pid, weekOf(), b.mode, score, level, b.v, run, Date.now()).run();
  return board(env, b.mode, b.pid, headers);
}

// Each player's best this week: checked scores, plus the asking player's own scores still being
// checked (marked), so they see their own game at once. Nobody else's unchecked score shows.
const BEST = `WITH entries AS (
    SELECT pid, score, level, updated, 0 AS pending FROM weekly WHERE week = ?1 AND mode = ?2
    UNION ALL
    SELECT pid, score, level, updated, 1 AS pending FROM runs WHERE week = ?1 AND mode = ?2 AND status = 'pending' AND pid = ?3
  ), ranked AS (
    SELECT pid, score, level, updated, pending, ROW_NUMBER() OVER (PARTITION BY pid ORDER BY score DESC, pending ASC) AS n FROM entries
  ), best AS (SELECT pid, score, level, updated, pending FROM ranked WHERE n = 1)`;

// This week's top 10, and where this player stands.
async function board(env, mode, pid, headers) {
  const week = weekOf();
  const [top, me, total] = await env.DB.batch([
    env.DB.prepare(`${BEST} SELECT pid, score, level, pending FROM best ORDER BY score DESC, updated ASC LIMIT 10`).bind(week, mode, pid),
    env.DB.prepare(`${BEST} SELECT b.score, b.level, b.pending,
      (SELECT COUNT(*) FROM best o WHERE o.score > b.score OR (o.score = b.score AND o.updated < b.updated)) + 1 AS rank
      FROM best b WHERE b.pid = ?3`).bind(week, mode, pid),
    env.DB.prepare(`${BEST} SELECT COUNT(*) AS n FROM best`).bind(week, mode, pid),
  ]);
  const you = me.results[0] || null;
  const body = {
    week, mode, total: total.results[0]?.n || 0,
    you: { name: playerName(pid), ...(you ? { rank: you.rank, score: you.score, level: you.level, checking: !!you.pending } : {}) },
    top: top.results.map((r, i) => ({ rank: i + 1, name: playerName(r.pid), score: r.score, level: r.level, checking: !!r.pending, you: r.pid === pid })),
  };
  return new Response(JSON.stringify(body), { headers: { ...headers, 'content-type': 'application/json' } });
}

const authed = (req, env) => sameSecret((req.headers.get('authorization') || '').replace(/^Bearer\s+/i, ''), env.EXPORT_TOKEN);

// For the checker: games waiting to be replayed (oldest first). ?count=1 just counts them, so the
// checker can skip its heavy setup when there's nothing to do.
async function pending(req, env, url) {
  if (!authed(req, env)) return new Response('unauthorized', { status: 401 });
  if (url.searchParams.get('count')) {
    const r = await env.DB.prepare(`SELECT COUNT(*) AS n FROM runs WHERE status = 'pending'`).first();
    return new Response(String(r?.n || 0), { headers: { 'content-type': 'text/plain' } });
  }
  const { results } = await env.DB.prepare(`SELECT gid, pid, week, mode, score, level, v, body FROM runs WHERE status = 'pending' ORDER BY updated LIMIT 300`).all();
  return new Response(JSON.stringify(results.map((r) => ({ ...r, body: undefined, run: JSON.parse(r.body) }))), { headers: { 'content-type': 'application/json' } });
}

// From the checker: [{ gid, score, ok, reason }]. A passed game becomes a checked score (if it's
// that player's best this week in that mode); a failed one comes off the board for good.
async function verdict(req, env) {
  if (!authed(req, env)) return new Response('unauthorized', { status: 401 });
  const list = await req.json();
  const now = Date.now(), stmts = [];
  for (const v of Array.isArray(list) ? list.slice(0, 500) : []) {
    if (!GID.test(v?.gid || '')) continue;
    const score = Math.round(+v.score);
    // only settle the copy that was checked; a newer, longer copy stays pending
    // once settled, the moves aren't needed any more: keep only the score
    stmts.push(env.DB.prepare(`UPDATE runs SET status = ?2, reason = ?3, body = '' WHERE gid = ?1 AND score = ?4 AND status = 'pending'`)
      .bind(v.gid, v.ok ? 'ok' : 'bad', String(v.reason || '').slice(0, 120), score));
    if (v.ok) {
      stmts.push(env.DB.prepare(`INSERT INTO weekly (week, mode, pid, score, level, updated)
        SELECT week, mode, pid, score, level, ?2 FROM runs WHERE gid = ?1 AND score = ?3 AND status = 'ok'
        ON CONFLICT (week, mode, pid) DO UPDATE SET score = excluded.score, level = excluded.level, updated = excluded.updated
        WHERE excluded.score > weekly.score`).bind(v.gid, now, score));
    }
  }
  if (stmts.length) await env.DB.batch(stmts);
  return new Response(JSON.stringify({ settled: stmts.length }), { headers: { 'content-type': 'application/json' } });
}

// The export goes into a public repo, so ids are swapped for stand-ins: the same id always gets
// the same stand-in (counts of players, returns and sessions still work), but a stand-in can't
// be turned back into the id, or into the name it shows on the leaderboard, without the secret
// PSEUDO_KEY. Never change that secret, or every player looks new from then on.
async function standIns(env) {
  const secret = env.PSEUDO_KEY || env.EXPORT_TOKEN;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const memo = new Map();
  return async (id) => {
    if (!memo.has(id)) {
      const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(String(id))));
      memo.set(id, 'x' + Array.from(sig.slice(0, 8), (b) => b.toString(16).padStart(2, '0')).join(''));
    }
    return memo.get(id);
  };
}

async function exportDay(req, env, url) {
  if (!authed(req, env)) return new Response('unauthorized', { status: 401 });
  const day = url.searchParams.get('day') || '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return new Response('day=YYYY-MM-DD', { status: 400 });
  const { results } = await env.DB.prepare('SELECT day, updated, body FROM rec WHERE day = ?1 ORDER BY updated').bind(day).all();
  const swap = await standIns(env);
  const lines = [];
  for (const row of results) {
    const r = JSON.parse(row.body);
    for (const f of ['pid', 'k', 'sid']) if (r[f]) r[f] = await swap(r[f]);
    lines.push(JSON.stringify({ ...r, day: row.day, ts: row.updated }));
  }
  return new Response(lines.length ? lines.join('\n') + '\n' : '', { headers: { 'content-type': 'application/x-ndjson; charset=utf-8' } });
}

export default {
  async fetch(req, env) {
    const res = await route(req, env);
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(BASE_HEADERS)) if (!out.headers.has(k)) out.headers.set(k, v);
    return out;
  },
  scheduled,
};

async function route(req, env) {
  const url = new URL(req.url);
  const origin = allowedOrigin(req.headers.get('origin'), env);
  try {
    if (req.method === 'OPTIONS') return new Response(null, { status: origin ? 204 : 403, headers: cors(origin) });
    if (req.method === 'POST' && url.pathname === '/e') return await collect(req, env, origin);
    if (req.method === 'POST' && url.pathname === '/score') return await postScore(req, env, origin);
    if (req.method === 'GET' && url.pathname === '/pending') return await pending(req, env, url);
    if (req.method === 'POST' && url.pathname === '/verdict') return await verdict(req, env);
    if (req.method === 'GET' && url.pathname === '/board') {
      const mode = url.searchParams.get('mode'), pid = url.searchParams.get('pid') || '';
      if (!MODES.includes(mode) || !ID.test(pid)) return new Response('mode and pid needed', { status: 400, headers: cors(origin) });
      if (!allow('board', addr(req))) return busy(cors(origin), 15);
      return await board(env, mode, pid, cors(origin));
    }
    if (req.method === 'GET' && url.pathname === '/export') return await exportDay(req, env, url);
    if (req.method === 'GET' && url.pathname === '/') return new Response('Vowel Play stats collector: ok\n');
    return new Response('not found', { status: 404 });
  } catch (err) {
    console.error(err);
    return new Response('error', { status: 500, headers: cors(origin) });
  }
}

async function scheduled(event, env) {
  await env.DB.prepare('DELETE FROM rec WHERE updated < ?1').bind(Date.now() - KEEP_DAYS * 864e5).run();
  // past weeks: keep 8 weeks of boards, 3 weeks of raw games
  await env.DB.prepare('DELETE FROM weekly WHERE updated < ?1').bind(Date.now() - 56 * 864e5).run();
  await env.DB.prepare('DELETE FROM runs WHERE updated < ?1').bind(Date.now() - 21 * 864e5).run();
}
