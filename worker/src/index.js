/* The play-data collector for Vowel Play.

   POST /e          { r: [record, ...] } from the game. Each record is cleaned against
                    analytics/schema.js and stored (or replaces its older copy). Sent as text/plain
                    so browsers don't need a preflight, and so navigator.sendBeacon works.
   GET  /export?day=YYYY-MM-DD
                    Every record that last changed on that UTC day, one JSON object per line.
                    Needs "Authorization: Bearer <EXPORT_TOKEN>": the nightly GitHub Action uses it.
   POST /score      { pid, gid, mode, v, seed, hoards, log, score, level } from the game: a whole
                    game, stored as pending. Nothing reaches the board until it's replayed.
   GET  /pending    (token) Games waiting for the hourly replay check (tools/verify-runs.mjs).
   POST /verdict    (token) The check's results; passed games go on the board.
   GET  /board?mode=classic|action&pid=...
                    Today's checked top 10 for that mode (names are made from ids, see
                    public/js/names.js), plus where this player stands and their score being checked.
   GET  /           A health check.

   Stored per record: what the game sent (after cleaning), the country the request came from
   (Cloudflare works it out from the network), and when it arrived. Never the IP address, never
   the user agent string, never cookies. */
import { clean } from '../../analytics/schema.js';
import { playerName } from '../../public/js/names.js';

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

const cors = (origin) => (origin ? {
  'Access-Control-Allow-Origin': origin,
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'content-type',
  'Access-Control-Max-Age': '86400',
  Vary: 'Origin',
} : {});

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
const today = () => new Date().toISOString().slice(0, 10);

// A game for the leaderboard: stored as pending until the hourly replay check passes it.
// The score here is only a claim; the board shows nothing until the replay agrees.
async function postScore(req, env, origin) {
  const headers = cors(origin);
  if (!origin) return new Response('origin not allowed', { status: 403 });
  const text = await req.text();
  if (text.length > MAX_RUN) return new Response('too large', { status: 413, headers });
  let b;
  try { b = JSON.parse(text); } catch { return new Response('bad json', { status: 400, headers }); }
  const score = Math.round(+b?.score), level = Math.round(+b?.level);
  const ok = ID.test(b?.pid || '') && GID.test(b?.gid || '') && b.gid.startsWith(b.pid + '-') && MODES.includes(b?.mode)
    && BUILD.test(b?.v || '') && Number.isInteger(b?.seed) && Array.isArray(b?.log) && b.log.length <= 5000
    && b.hoards && typeof b.hoards === 'object' && score > 0 && score <= MAX_SCORE && level >= 1 && level <= 500;
  if (!ok) return new Response('bad run', { status: 400, headers });
  const run = JSON.stringify({ seed: b.seed, mode: b.mode, v: b.v, hoards: b.hoards, log: b.log, score, level });
  await env.DB.prepare(`INSERT INTO runs (gid, pid, day, mode, score, level, v, body, status, updated) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'pending', ?9)
    ON CONFLICT (gid) DO UPDATE SET day = excluded.day, score = excluded.score, level = excluded.level, v = excluded.v, body = excluded.body,
      status = 'pending', reason = NULL, updated = excluded.updated
    WHERE excluded.score > runs.score AND runs.pid = excluded.pid AND runs.status != 'bad'`)
    .bind(b.gid, b.pid, today(), b.mode, score, level, b.v, run, Date.now()).run();
  return board(env, b.mode, b.pid, headers);
}

// Today's checked top 10, plus where this player stands (and their best score still being checked).
async function board(env, mode, pid, headers) {
  const day = today();
  const [top, me, total, pend] = await env.DB.batch([
    env.DB.prepare('SELECT pid, score, level FROM daily WHERE day = ?1 AND mode = ?2 ORDER BY score DESC, updated ASC LIMIT 10').bind(day, mode),
    env.DB.prepare(`SELECT score, level, (SELECT COUNT(*) FROM daily d2 WHERE d2.day = ?1 AND d2.mode = ?2 AND
      (d2.score > d.score OR (d2.score = d.score AND d2.updated < d.updated))) + 1 AS rank
      FROM daily d WHERE day = ?1 AND mode = ?2 AND pid = ?3`).bind(day, mode, pid),
    env.DB.prepare('SELECT COUNT(*) AS n FROM daily WHERE day = ?1 AND mode = ?2').bind(day, mode),
    env.DB.prepare(`SELECT score, level, (SELECT COUNT(*) FROM daily d WHERE d.day = ?1 AND d.mode = ?2 AND d.score > r.score AND d.pid != ?3) + 1 AS rank
      FROM runs r WHERE pid = ?3 AND day = ?1 AND mode = ?2 AND status = 'pending' ORDER BY score DESC LIMIT 1`).bind(day, mode, pid),
  ]);
  const you = me.results[0] || null, p = pend.results[0] || null;
  const body = {
    day, mode, total: total.results[0]?.n || 0,
    you: {
      name: playerName(pid),
      ...(you ? { rank: you.rank, score: you.score, level: you.level } : {}),
      ...(p && (!you || p.score > you.score) ? { pending: p.score, pendingLevel: p.level, pendingRank: p.rank } : {}),
    },
    top: top.results.map((r, i) => ({ rank: i + 1, name: playerName(r.pid), score: r.score, level: r.level, you: r.pid === pid })),
  };
  return new Response(JSON.stringify(body), { headers: { ...headers, 'content-type': 'application/json', 'cache-control': 'no-store' } });
}

const authed = (req, env) => sameSecret((req.headers.get('authorization') || '').replace(/^Bearer\s+/i, ''), env.EXPORT_TOKEN);

// For the checker: games waiting to be replayed (oldest first).
async function pending(req, env) {
  if (!authed(req, env)) return new Response('unauthorized', { status: 401 });
  const { results } = await env.DB.prepare(`SELECT gid, pid, day, mode, score, level, v, body FROM runs WHERE status = 'pending' ORDER BY updated LIMIT 300`).all();
  return new Response(JSON.stringify(results.map((r) => ({ ...r, body: undefined, run: JSON.parse(r.body) }))), { headers: { 'content-type': 'application/json' } });
}

// From the checker: [{ gid, score, ok, reason }]. A passed game goes on the board (if it's that
// player's best today in that mode); a failed one never does.
async function verdict(req, env) {
  if (!authed(req, env)) return new Response('unauthorized', { status: 401 });
  const list = await req.json();
  const now = Date.now(), stmts = [];
  for (const v of Array.isArray(list) ? list.slice(0, 500) : []) {
    if (!GID.test(v?.gid || '')) continue;
    const score = Math.round(+v.score);
    // only settle the version that was checked; a newer, longer copy stays pending
    stmts.push(env.DB.prepare(`UPDATE runs SET status = ?2, reason = ?3 WHERE gid = ?1 AND score = ?4 AND status = 'pending'`)
      .bind(v.gid, v.ok ? 'ok' : 'bad', String(v.reason || '').slice(0, 120), score));
    if (v.ok) {
      stmts.push(env.DB.prepare(`INSERT INTO daily (day, mode, pid, score, level, updated)
        SELECT day, mode, pid, score, level, ?2 FROM runs WHERE gid = ?1 AND score = ?3 AND status = 'ok'
        ON CONFLICT (day, mode, pid) DO UPDATE SET score = excluded.score, level = excluded.level, updated = excluded.updated
        WHERE excluded.score > daily.score`).bind(v.gid, now, score));
    }
  }
  if (stmts.length) await env.DB.batch(stmts);
  return new Response(JSON.stringify({ settled: stmts.length }), { headers: { 'content-type': 'application/json' } });
}

async function exportDay(req, env, url) {
  if (!authed(req, env)) return new Response('unauthorized', { status: 401 });
  const day = url.searchParams.get('day') || '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return new Response('day=YYYY-MM-DD', { status: 400 });
  const { results } = await env.DB.prepare('SELECT day, updated, body FROM rec WHERE day = ?1 ORDER BY updated').bind(day).all();
  const lines = results.map((row) => JSON.stringify({ ...JSON.parse(row.body), day: row.day, ts: row.updated }));
  return new Response(lines.length ? lines.join('\n') + '\n' : '', { headers: { 'content-type': 'application/x-ndjson; charset=utf-8' } });
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const origin = allowedOrigin(req.headers.get('origin'), env);
    try {
      if (req.method === 'OPTIONS') return new Response(null, { status: origin ? 204 : 403, headers: cors(origin) });
      if (req.method === 'POST' && url.pathname === '/e') return await collect(req, env, origin);
      if (req.method === 'POST' && url.pathname === '/score') return await postScore(req, env, origin);
      if (req.method === 'GET' && url.pathname === '/pending') return await pending(req, env);
      if (req.method === 'POST' && url.pathname === '/verdict') return await verdict(req, env);
      if (req.method === 'GET' && url.pathname === '/board') {
        const mode = url.searchParams.get('mode'), pid = url.searchParams.get('pid') || '';
        if (!MODES.includes(mode) || !ID.test(pid)) return new Response('mode and pid needed', { status: 400, headers: cors(origin) });
        return await board(env, mode, pid, cors(origin));
      }
      if (req.method === 'GET' && url.pathname === '/export') return await exportDay(req, env, url);
      if (req.method === 'GET' && url.pathname === '/') return new Response('Vowel Play stats collector: ok\n');
      return new Response('not found', { status: 404 });
    } catch (err) {
      console.error(err);
      return new Response('error', { status: 500, headers: cors(origin) });
    }
  },
  async scheduled(event, env) {
    await env.DB.prepare('DELETE FROM rec WHERE updated < ?1').bind(Date.now() - KEEP_DAYS * 864e5).run();
    await env.DB.prepare('DELETE FROM daily WHERE updated < ?1').bind(Date.now() - 14 * 864e5).run();
    await env.DB.prepare('DELETE FROM runs WHERE updated < ?1').bind(Date.now() - 14 * 864e5).run();
  },
};
