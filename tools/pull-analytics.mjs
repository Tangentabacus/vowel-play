#!/usr/bin/env node
/* Copies play data from the collector (worker/) into the repo, one file per UTC day:
     analytics/log/YYYY/MM-DD.jsonl
   Each run re-fetches today and yesterday (records change as sessions and games grow) and any day
   missed since the last run, up to 60 days back. Git keeps the permanent history.

   Needs STATS_URL (the worker's address) and STATS_TOKEN (its EXPORT_TOKEN).
     node tools/pull-analytics.mjs                                                               */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const base = (process.env.STATS_URL || '').replace(/\/+$/, '');
const token = process.env.STATS_TOKEN || '';
if (!base || !token) { console.log('STATS_URL / STATS_TOKEN not set: nothing to pull'); process.exit(0); }

const statePath = join(root, 'analytics/state.json');
const state = existsSync(statePath) ? JSON.parse(readFileSync(statePath, 'utf8')) : {};
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
const now = Date.now();
const days = new Set([iso(now), iso(now - 864e5)]);
if (state.lastPulled) {
  for (let t = Date.parse(state.lastPulled); t < now && days.size < 62; t += 864e5) days.add(iso(t));
}

let total = 0;
for (const day of [...days].sort()) {
  const res = await fetch(`${base}/export?day=${day}`, { headers: { authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`export ${day}: HTTP ${res.status}`);
  const text = await res.text();
  const n = text.split('\n').filter(Boolean).length;
  const file = join(root, 'analytics/log', day.slice(0, 4), day.slice(5) + '.jsonl');
  if (n || existsSync(file)) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
  total += n;
  console.log(`${day}: ${n} records`);
}
writeFileSync(statePath, JSON.stringify({ lastPulled: iso(now - 864e5) }, null, 1) + '\n');
console.log(`pulled ${total} records`);
