# How Vowel Play talks to its server

This is the contract between the game and its collector (`worker/`, a Cloudflare Worker with a D1
database). It covers how the web game behaves today, and how any future client must behave,
such as an iOS app. Code that implements each part: `public/js/journal.js` (play data),
`public/js/leaderboard.js` (scores), `worker/src/index.js` (the server) and
`tools/verify-runs.mjs` (the score check).

## Principles
- **No accounts and no personal data.** A player is a random id made on the device. There are no
  names to type, no email, no IP addresses, no cookies and no device fingerprints.
- **The device is the source of truth for progress.** Stats, stashes and saved games live on
  the device only. The server holds play data (for stats) and leaderboard scores.
- **Nothing is lost to a bad connection.** Everything waits in an outbox on the device until the
  server confirms it has it.
- **The server never trusts a claimed score.** It accepts a whole game and replays it.
- **Zero cost.** Everything stays inside free tiers. When a limit is reached, requests fail
  for a while; nothing is ever billed.

## Identity
- `pid`: 6–20 characters, `a-z0-9`, random, made once per install (12 characters from
  `crypto.getRandomValues`). It is the player's only identity. Treat it like a password: it is
  never shown, never put in a URL that can be shared, and never published.
- **Display name:** made from the pid by `public/js/names.js` (for example "Plucky Falcon 79").
  It is the same on every client and is the only thing other players see.
- **iOS app:** store the pid in the app's own storage, not the Keychain, so deleting the app
  starts fresh, the same as clearing site data. Reset all progress keeps the pid. Scores already
  on this week's board stay until the week ends.

## Endpoints
All game requests are `POST` with `content-type: text/plain` and a JSON body. Plain text avoids
a CORS preflight and lets `navigator.sendBeacon` work. Every response has `Cache-Control:
no-store`, `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer`.

| Endpoint | Who calls it | What it does |
|---|---|---|
| `POST /e` | game | Play-data records `{ r: [record, ...] }`, at most 30 per request and 64 KB. Records are upserted by key `k`. Shapes are defined in `analytics/schema.js`; unknown fields are dropped. Answers `204`. |
| `POST /score` | game | One whole game: `{ pid, gid, mode, v, seed, hoards, log, score, level }`, at most 256 KB. Answers with the board (as for `/board`). |
| `GET /board?mode=classic\|action&pid=` | game | This week's top 10 and the player's own place. |
| `GET /pending`, `POST /verdict` | score check (token) | Games waiting for the check, and the check's results. |
| `GET /export?day=` | play-data copy (token) | One day of play data, with ids swapped for stand-ins. |
| `GET /` | anyone | Health check. |

**Origins:** requests must come from an allowed origin (`ALLOWED_ORIGINS` in
`worker/wrangler.toml`, plus localhost). An origin check only keeps out casual misuse. The real
protection is the replay check and the limits below. **For an iOS app built as a web view,
add the app's origin to `ALLOWED_ORIGINS`** (for example `capacitor://localhost`). A native
app sends that same `Origin` header.

## The leaderboard
- **The week:** Monday 00:00 UTC to the next Monday. Each player's best score per mode counts.
  The week is decided by the server when a game arrives.
- **Game id:** `gid` = `<pid>-<seed in base 36>`. Each game is sent again whenever its score has
  gone up: at most every 20 seconds while playing, and right away when the game ends. The
  server keeps the highest copy of each game.
- **Build:** `v` is the 8-character git commit the client was built from. The check reads that
  commit's rules, word list and stashes to replay the game, so **every build that sends scores
  must be a commit on this repo's `main` branch**, and `public/js/game.js` must stay the single
  source of the rules. A native app must either run the same `game.js` (for example in
  JavaScriptCore or a web view) or reproduce it exactly, including its random number generator
  and its fixed 0.1-second Action steps. Builds marked `dev` are never ranked.
- **Who sees what:**
  - The player who sent a game sees it on the board at once, marked as being checked.
  - Everyone else sees it only after it passes the replay check.
  - The check runs every 5 minutes on GitHub Actions; GitHub sometimes runs it late.
  - A game that fails the check is removed for good.
  - Once a game is checked, its moves are deleted and only the score is kept.
- **Checks when a game arrives:** before storing a game, the server checks that:
  - its shape is valid;
  - the level matches the score exactly (each level needs `levelTarget(level)` more points);
  - the score is possible for the number of words played (very generous: about 12 times
    what an expert scores).
- **Checks when a game is replayed:** every move must be legal and the replay must reach the
  claimed score and level. Words made faster than a person can play are rejected.

## Limits, and what the client does when it hits one
| Limit | Value | Answer |
|---|---|---|
| Play data per network address | ~1/s, bursts of 60 | `429` |
| Games sent per network address | 1 per 3s, bursts of 20 | `429` |
| Games sent per player | 1 per 8s, bursts of 8 | `429` |
| Games waiting for the check, per player | 6 | `429`, `Retry-After: 300` |
| Games waiting for the check, everyone | 5,000 | `503`, `Retry-After: 600` |
| Board reads per network address | ~1/s, bursts of 40 | `429` |

Address limits are counted in memory only. Addresses are never stored. Limits are generous
because a school or office can share one address.

**Client rules (all clients):**
- **Keep it until it's confirmed.** Queue the newest copy of each record or game on the device
  first. Remove it only after a `2xx`, or after a `4xx` other than `408` or `429`; those mean
  "never valid", so retrying won't help.
- **Back off.** On `408`, `429`, `5xx` or a network error, wait `Retry-After` if given. Otherwise
  wait 20 seconds, doubling up to 10 minutes. Retry at once when the device comes back online.
- **Send what's left when closing.** When the app closes or goes to the background, send what's
  waiting with one last best-effort request (`sendBeacon` on the web). A repeat is harmless:
  the server keeps the newest copy.
- **Cap the queues.** Keep at most 6 games and 300 play-data records. Drop games from past weeks.
- **Turning off.** Turning the leaderboard off clears queued games. Turning play data off
  clears queued records.
- **Board refreshes.** Refresh the board every 15 seconds while it's on screen and every 30
  seconds for the in-game rank. Never refresh it while the app is in the background.

## Data kept, and for how long
| What | Where | Kept |
|---|---|---|
| Play-data records (plus country, from the network) | collector | 120 days |
| Play data with stand-in ids | this repo, `analytics/log/` (public) | permanently |
| Games waiting for the check (all moves) | collector | until checked |
| Checked or rejected games (score only) | collector | 3 weeks |
| Weekly boards (scores only) | collector | 8 weeks |

**Stand-in ids:** the public copy replaces `pid`, `sid` and `k` with stand-ins made with the
secret `PSEUDO_KEY`. The same id always gets the same stand-in, so player counts and returns
still work. A stand-in can't be traced back to a player or to their leaderboard name. Never
change `PSEUDO_KEY`, or every player will look new.

The score check's public GitHub log prints only scores and reasons, never ids.

## The web page
- **Content Security Policy:** the page loads only its own files. It connects only to the
  collector and to `api.dictionaryapi.dev`, which supplies definitions and receives only the
  word.
- **Referrers:** the page sends no referrer, so no request carries the page's address.
- **When adding a new outside service:** add its address to `connect-src` in
  `public/index.html`, and add it to this document.
