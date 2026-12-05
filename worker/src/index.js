/* The play-data collector for Vowel Play.

   POST /e          { r: [record, ...] } from the game. Each record is cleaned against
                    analytics/schema.js and stored (or replaces its older copy). Sent as text/plain
                    so browsers don't need a preflight, and so navigator.sendBeacon works.
   GET  /export?day=YYYY-MM-DD
                    Every record that last changed on that UTC day, one JSON object per line.
                    Needs "Authorization: Bearer <EXPORT_TOKEN>": the nightly GitHub Action uses it.
   GET  /           A health check.

   Stored per record: what the game sent (after cleaning), the country the request came from
   (Cloudflare works it out from the network), and when it arrived. Never the IP address, never
   the user agent string, never cookies. */
import { clean } from '../../analytics/schema.js';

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
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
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

async function exportDay(req, env, url) {
  const auth = req.headers.get('authorization') || '';
  if (!sameSecret(auth.replace(/^Bearer\s+/i, ''), env.EXPORT_TOKEN)) return new Response('unauthorized', { status: 401 });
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
  },
};
