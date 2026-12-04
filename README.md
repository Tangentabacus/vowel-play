# Vowel Play

*A word game with a little arson.*

Link touching letters on a honeycomb board to spell words. Longer words earn gem tiles that multiply your score. Short words invite **embers**, which burn down through the board. If one reaches the floor and you don't use it in time, the game is over.

No install, no account. Open the page and play. Saves, stats and stash progress live in your browser (`localStorage`).

## Modes
- **Classic**: untimed. Embers burn one row per turn. An ember on the bottom row must go into your very next word.
- **Action**: embers spawn and burn on a clock. Once one hits the floor you have 10 seconds.

## Features
- 194k-word curated dictionary, rebuilt weekly from open word lists
- Gem tiles: Mint (5 letters), Amber (6), Cobalt (7), Prism (8+), which stack multipliers and resist burning
- Bonus Word with escalating rewards
- **Stashes**: 16 themed word collections that unlock and fill in across games
- Sprocket the robot: watches the board, reacts to how well you play (chest LEDs are its hype meter), gets bored and dozes off if you leave it hanging. Tap it to reshuffle the board (embers rush in)
- Works on iPhone/Android (add to Home Screen for full-screen play) and desktop
- Tap, drag, or type; works on phones and desktops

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
