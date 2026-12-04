# Vowel Play

*A word game with a little shock value.*

Link touching letters on a honeycomb board to spell words. Longer words earn gem tiles that multiply your score. Short words attract **sparks**: electrified tiles that short out the tile beneath them and sink toward the bottom. If a spark reaches the bottom row and you don't use it in time, it zaps Sprocket the robot and the game is over.

No install, no account. Open the page and play. Saves, stats and stash progress live in your browser (`localStorage`).

## Modes
- **Classic**: untimed. Sparks sink one row per turn. A spark on the bottom row must go into your very next word.
- **Action**: sparks drop and surge on a clock. Once one reaches the bottom you have 10 seconds.

### How sparks are paced
Sparks are always vowels and drop into random columns. The drop rate starts low (about 1 word in 10 at level 1) and climbs to a plateau around level 8–10 instead of rising forever, so the pressure levels off. Short words make a drop more likely; long words make it less likely. Safety valves keep it pressure, not doom: at most 2–4 sparks at once (by level), no new drop while one is on the bottom row, never two in one column, only one spark on the bottom row at a time, and a few spark-free opening turns. All the numbers live in `SPARK` in `public/js/game.js` and were tuned with `node tools/sim-sparks.mjs`, which plays thousands of bot games at three skill levels.

## Features
- 194k-word curated dictionary, rebuilt weekly from open word lists
- Gem tiles: Mint ● (5 letters), Amber ▲ (6), Cobalt ◆ (7), Prism ★ (8+), which stack multipliers and survive several surges
- Bonus Word with escalating rewards
- **Stashes**: 16 themed word collections that unlock and fill in across games
- Sprocket the robot: watches the board, reacts to how well you play (chest LEDs are its hype meter), gets bored and dozes off if you leave it hanging, and panics when a spark reaches the bottom. Tap it to reshuffle the board (sparks rush in)
- Big, high-contrast tiles: every letter is at least 4.5:1 against its tile, and special tiles carry a shape marker (● ▲ ◆ ★ ⚡) so colour is never the only cue
- Works on iPhone (portrait and landscape; add to Home Screen for full-screen play), Android and desktop
- A ~20-second scripted intro on first play (tap anywhere to skip; replay it from How to play)
- Tap, drag, or type

## Field reports and public stats
The game keeps an anonymous play journal in the browser: sessions, play time, how far games get and how they end, word *lengths* (never the words), how words are entered, gems, sparks, the intro, device type and errors. It uses a random id and dates without times, and players can switch it off in **Stats**.

Nothing leaves the browser unless the player presses **Stats → Send a field report**, which opens a prefilled public GitHub issue they read before submitting ("What's in it?" shows it first). The **Field reports** workflow (`.github/workflows/field-reports.yml`) collects those issues, closes each with a thank-you, and rebuilds the public page at [`/stats/`](https://tangentabacus.github.io/vowel-play/stats/) with `tools/build-stats.cjs`. Reports are untrusted: only the exact keys the game writes are kept, every number is clamped, errors are shown only by code location, and everything is HTML-escaped. Each player counts once, by their latest report.

## The dictionary
`tools/build-dictionary.mjs` merges:
- [ENABLE](https://github.com/dolph/dictionary) (public domain)
- the latest [Wordnik wordlist](https://github.com/wordnik/wordlist) (MIT), which is picked up automatically when they publish a new one
- `data/additions.txt` for newer words you want to add yourself

It keeps only words of 3–15 letters a–z, removes offensive terms ([LDNOOBW](https://github.com/LDNOOBW/List-of-Dirty-Naughty-Obscene-and-Otherwise-Bad-Words) plus `data/blocklist.txt`, with `data/allowlist.txt` for false positives), and drops words with a Q that isn't followed by U, because the board only deals "Qu" tiles. Bonus Words come from the [google-10000-english](https://github.com/first20hours/google-10000-english) no-swears list.

The GitHub Action rebuilds the list on every push and every Monday. If an upstream source is down, it keeps the committed copy.

```sh
node tools/build-dictionary.mjs   # rebuild locally
python -m http.server 8765 --directory public   # play at http://localhost:8765
```

## License
Code: MIT. Word lists: see their sources above.
