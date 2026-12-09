# Vowel Play

*A word game with a little shock value.*

Link touching letters on a honeycomb board to spell words. Longer words earn gem tiles that multiply your score. Short words attract **sparks**: electrified tiles that short out the tile beneath them and sink toward the bottom. If a spark reaches the bottom row and you don't use it in time, it zaps Sprocket the robot and the game is over.

No install, no account. Open the page and play. Saves, stats and stash progress live in your browser (`localStorage`).

## Modes
- **Challenge** (the main mode): sparks drop and surge on a clock. Once one reaches the bottom you have 10 seconds.
- **Endless**: no clock. Sparks sink one row per turn. A spark on the bottom row must go into your very next word.

(In the code and data the two modes keep their original ids: `action` is Challenge, `classic` is Endless.)

### How sparks are paced
Sparks are always vowels and drop into random columns. The drop rate starts low (about 1 word in 10 at level 1) and climbs to a plateau around level 8–10 instead of rising forever, so the pressure levels off. Short words make a drop more likely; long words make it less likely. Safety valves keep it pressure, not doom: at most 2–4 sparks at once (by level), no new drop while one is on the bottom row, never two in one column, only one spark on the bottom row at a time, and a few spark-free opening turns. All the numbers live in `SPARK` in `public/js/game.js` and were tuned with `node tools/sim-sparks.mjs`, which plays thousands of bot games at three skill levels.

## Features
- 194k-word curated dictionary, rebuilt weekly from open word lists
- Gem tiles: Mint ● (5 letters), Amber ▲ (6), Cobalt ◆ (7), Prism ★ (8+), which stack multipliers and survive several surges
- Bonus Word with escalating rewards
- **Stashes**: 31 themed word collections (dog breeds, foods, sports and more, with names like "Who's a Good Boy?" and "Oodles of Noodles") that fill in across games: +50 a new word, +250 every 10, +2,000 for a full one, and a reward (an outfit or theme) at 20 found
- **Coins and the Shop**: coins from long words, stash finds, level-ups and bonus words buy avatars (Biscuit the dog, Mittens the cat, Boo, Ember the dragon, Zib the alien, Bamboo the panda), outfits and themes. Kept on the device only; never part of the score (`public/js/looks.js`)
- **In a game**: the book button lists every word you made (tap one for its meaning) and your stashes, with a coin-powered Sniff that points out a stash word on the board
- Sprocket the robot: watches the board, reacts to how well you play (chest LEDs are its hype meter), gets bored and dozes off if you leave it hanging, and panics when a spark reaches the bottom. Tap it to reshuffle the board (sparks rush in)
- Big, high-contrast tiles: every letter is at least 4.5:1 against its tile, and special tiles carry a shape marker (● ▲ ◆ ★ ⚡) so colour is never the only cue
- Works on iPhone (portrait and landscape; add to Home Screen for full-screen play), Android and desktop
- A ~20-second scripted intro on first play (tap anywhere to skip; replay it from How to play)
- **Combo battery**: quick words in a row (within 10s of each other) charge Sprocket's battery; it holds for 5s after each word, then slowly burns off. A full battery sets off OVERDRIVE (a burst worth 60% of the level's target, then double points for 9 seconds), with the background crackling as it charges
- Now and then (every 5–10 words, at random) Sprocket says what one of your words means: short, sometimes silly definitions of its own (`public/data/defs.json`), or, for other words, [WordNet](https://wordnet.princeton.edu/) shipped with the game (`public/data/defs/`, built by `tools/build-defs.mjs`, works offline), with the [Free Dictionary API](https://dictionaryapi.dev/) (Wiktionary, CC BY-SA) as a last resort. Tap any word in the in-game word list for its meaning. Words it has already defined are skipped
- **Reshuffle asks first**: tapping Sprocket opens a confirmation, so a stray tap can't scramble the board
- **Weekly leaderboard**: each player's best score this week (Monday to Monday, UTC) per mode. It follows play live: your own new scores show at once, marked "checking"; other players' appear once they pass the replay check (usually within minutes). The board refreshes itself while it's open. The top bar shows your place; tap it for the top 10. Names are made from the player's random id (`public/js/names.js`), never typed, and players can opt out in Stats
- **Reset all progress** (Stats): wipes stats, stashes and saved games and replays the intro and tips, after a confirmation. Sound and privacy settings are kept
- Tooltips on hover (after a short pause) and keyboard focus, plus next-step nudges for new players on the same clock as the hints; screen-reader announcements for words, levels, sparks and game over
- The intro is a guided tour: Sprocket flies to each part of the screen, points at it, and a spotlight dims everything else
- New-player help: Sprocket points out the first spark that lands, and lights up a playable word if a turn drags on (after 5s for a player's first two words, 10s up to their 5th, 30s up to their 10th, then never). Gem tiles shimmer so they get noticed
- Tap, drag, or type

## Play data and public stats
The game sends anonymous play data on its own, with nothing for the player to do: how long visits last and whether players come back, how far games get and how they end, how fast levels come, word *lengths* (never the words), how words are entered, gems, sparks, the intro, which buttons get used, device, browser, window size, language, country, the site that linked them, and errors. A random id kept on the device stands in for the player. There are no names, accounts, cookies or IP addresses. Players can switch it off in **Stats**.

How it flows:
1. **The game** (`public/js/journal.js`) keeps session, game and error records in a localStorage outbox. It sends them every minute while playing, when a game ends, and when the page is hidden or closed (`sendBeacon`). Each record keeps its key as it grows, so a repeat send just replaces the older copy. Offline play waits and sends later. Local copies (`localhost`) never send unless you add `?telemetry=<collector>/e`.
2. **The collector** (`worker/`, a Cloudflare Worker with a D1 database, both free tier) checks every record against `analytics/schema.js`, drops anything else, adds the country, and stores it. It accepts posts only from the game's own site.
3. **The Play data workflow** (`.github/workflows/analytics.yml`) runs every 6 hours. It copies new data into `analytics/log/YYYY/MM-DD.jsonl` with `tools/pull-analytics.mjs`, so git keeps the permanent history. It then rebuilds [`/stats/`](https://tangentabacus.github.io/vowel-play/stats/) with `tools/build-stats.mjs`. The page shows players per day, the path from first visit to hooked, return rates, levels and pace, how games end, the intro, devices, errors (by code location only) and a by-version table for checking whether a change helped.

## The weekly leaderboard, and why scores can't be faked
Every game is replayable: all randomness comes from a seeded generator, the combo battery runs on the game's own clock, Action mode advances in fixed 0.1s steps, and every move is logged (`public/js/game.js`). Only basic arithmetic feeds decisions (`dexp` instead of `Math.exp`), so a replay comes out identical in every browser engine.

The game never just claims a score. It sends the whole game to the collector: the seed, the starting stash progress, every move with its time, and the build it was played on (each deploy stamps the commit id into the script addresses). The player sees it on the board right away, marked *checking*; other players see it once it passes. Before storing it, the collector turns away anything malformed or impossible (the level must match the score, and the score must be possible for the number of words), and rate limits stop floods. Every 5 minutes the **Leaderboard check** workflow runs `tools/verify-runs.mjs`, which:
- loads the rules, word list and stashes of that exact commit from git;
- replays the game move by move;
- passes it only if the replay gives the same score and level, every word is real and on the board, and the timing is humanly possible.

Passed games lose the *checking* mark and appear for everyone. Failed ones come off the board for good, usually within minutes; GitHub can run 5-minute schedules late when it's busy. A quick first job asks the collector whether anything is waiting, so idle runs take only seconds.

What it can't stop: someone using a word-finder program and entering the words by hand at human speed.

To keep replays exact, the word list is served exactly as committed. The **Dictionary refresh** workflow rebuilds it every Monday and commits it, rather than the deploy rebuilding it on the fly.

How the game and server behave (privacy, limits, retries, what any future app must do) is in [docs/backend.md](docs/backend.md).

## Costs: none
Everything runs on free tiers with no card on file, so nothing can ever be billed:
- **GitHub:** Pages and Actions are free for public repositories.
- **Cloudflare Workers + D1:** the free plan allows 100,000 requests a day and 5 GB of storage. If it's ever exceeded, requests fail until the next day; there's no overage charge on the free plan.
- **Free Dictionary API:** free, with no key.

Durability:
- **Play data:** copied into git every 6 hours.
- **Leaderboard rows:** boards kept 8 weeks, raw games 3 weeks.
- **Collector rows:** pruned after 120 days.
- **Schedules:** GitHub switches off scheduled workflows after 60 days without repo activity, so the Leaderboard check makes a tiny commit (`.github/keepalive`) whenever the repo has been quiet for 6 weeks.

### Setting up the collector (once)
```
cd worker
npm install
npx wrangler login
npx wrangler d1 create vowel-play-stats          # put the database_id it prints into wrangler.toml
npx wrangler d1 execute vowel-play-stats --remote --file schema.sql
npx wrangler secret put EXPORT_TOKEN             # any long random string
npx wrangler secret put PSEUDO_KEY               # another long random string; never change it
npx wrangler deploy                              # prints the worker's URL
```
Then set `COLLECTOR` in `public/js/journal.js` to `<worker URL>/e`. Add two repository secrets: `STATS_URL` (the worker URL) and `STATS_TOKEN` (the same EXPORT_TOKEN). The Play data and Leaderboard check workflows both use them. Test locally with `npx wrangler dev`, with `EXPORT_TOKEN=...` in `worker/.dev.vars`.

## The dictionary
`tools/build-dictionary.mjs` merges:
- [ENABLE](https://github.com/dolph/dictionary) (public domain)
- the latest [Wordnik wordlist](https://github.com/wordnik/wordlist) (MIT), which is picked up automatically when they publish a new one
- `data/additions.txt` for newer words you want to add yourself

It keeps only words of 3–15 letters a–z, removes offensive terms ([LDNOOBW](https://github.com/LDNOOBW/List-of-Dirty-Naughty-Obscene-and-Otherwise-Bad-Words) plus `data/blocklist.txt`, with `data/allowlist.txt` for false positives), and drops words with a Q that isn't followed by U, because the board only deals "Qu" tiles. Bonus Words come from the [google-10000-english](https://github.com/first20hours/google-10000-english) no-swears list.

The Dictionary refresh workflow rebuilds the list every Monday and commits it. If an upstream source is down, it keeps the committed copy.

```sh
node tools/build-dictionary.mjs   # rebuild locally
python -m http.server 8765 --directory public   # play at http://localhost:8765
```

## License
Code: MIT. Word lists: see their sources above.
