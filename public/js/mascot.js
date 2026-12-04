// Bandit, the resident raccoon. Original character art, drawn inline as SVG.
export const MASCOT_SVG = `
<svg viewBox="0 0 120 112" class="bandit" aria-hidden="true">
  <g class="body-bob">
    <g class="ears">
      <path d="M22 40 L18 10 Q20 6 25 9 L46 28 Z" fill="#7f7a96"/>
      <path d="M26 33 L24 16 L38 28 Z" fill="#f2b7c6"/>
      <path d="M98 40 L102 10 Q100 6 95 9 L74 28 Z" fill="#7f7a96"/>
      <path d="M94 33 L96 16 L82 28 Z" fill="#f2b7c6"/>
    </g>
    <ellipse cx="60" cy="62" rx="46" ry="38" fill="#a7a3bc"/>
    <path d="M60 24 Q66 40 60 50 Q54 40 60 24 Z" fill="#5d5873"/>
    <path d="M14 66 Q30 92 60 98 Q90 92 106 66 Q96 80 60 84 Q24 80 14 66 Z" fill="#8e89a6"/>
    <path d="M16 58 Q26 44 46 50 Q56 54 60 60 Q64 54 74 50 Q94 44 104 58 Q100 72 84 72 Q70 72 60 64 Q50 72 36 72 Q20 72 16 58 Z" fill="#2b2639"/>
    <ellipse cx="60" cy="80" rx="22" ry="15" fill="#f1eef8"/>
    <g class="eyes-open">
      <circle cx="40" cy="60" r="8.5" fill="#fff"/>
      <circle cx="80" cy="60" r="8.5" fill="#fff"/>
      <circle class="pupil" cx="41" cy="61" r="4.6" fill="#1b1726"/>
      <circle class="pupil" cx="79" cy="61" r="4.6" fill="#1b1726"/>
      <circle cx="43" cy="58.5" r="1.6" fill="#fff"/>
      <circle cx="81" cy="58.5" r="1.6" fill="#fff"/>
      <rect class="lid" x="30" y="50" width="20" height="20" fill="#2b2639"/>
      <rect class="lid" x="70" y="50" width="20" height="20" fill="#2b2639"/>
    </g>
    <g class="eyes-happy">
      <path d="M33 62 Q40 52 47 62" stroke="#fff" stroke-width="3.5" fill="none" stroke-linecap="round"/>
      <path d="M73 62 Q80 52 87 62" stroke="#fff" stroke-width="3.5" fill="none" stroke-linecap="round"/>
    </g>
    <g class="eyes-sad">
      <path d="M33 60 Q40 66 47 60" stroke="#fff" stroke-width="3.5" fill="none" stroke-linecap="round"/>
      <path d="M73 60 Q80 66 87 60" stroke="#fff" stroke-width="3.5" fill="none" stroke-linecap="round"/>
    </g>
    <g class="brows">
      <path d="M30 46 Q38 40 48 44" stroke="#2b2639" stroke-width="3" fill="none" stroke-linecap="round"/>
      <path d="M90 46 Q82 40 72 44" stroke="#2b2639" stroke-width="3" fill="none" stroke-linecap="round"/>
    </g>
    <ellipse cx="60" cy="74" rx="6.5" ry="4.5" fill="#1b1726"/>
    <path class="mouth" d="M52 84 Q60 91 68 84" stroke="#1b1726" stroke-width="2.4" fill="none" stroke-linecap="round"/>
    <path class="mouth-o" d="M56 86 a4 4 0 1 0 8 0 a4 4 0 1 0 -8 0" fill="#1b1726"/>
    <path class="sweat" d="M100 38 Q106 48 100 52 Q94 48 100 38 Z" fill="#7fd3ff"/>
  </g>
</svg>`;

export const QUIPS = {
  start: ['Link letters. Make words. Keep the embers off the floor.', 'Fresh board! Smells like opportunity. And smoke.', 'I rummaged up some letters for you.'],
  short: ['Three letters? Bold minimalism.', 'Short and sweet. The embers love that.', 'Cute word. Tiny, but cute.', 'Every word counts. Some count less.'],
  good: ['Ooh, nice one!', 'Now we\'re cooking. Not literally. Hopefully.', 'That\'s a keeper.', 'Smooth.', 'Very wordy of you.'],
  great: ['WHOA. Shiny!', 'I\'m putting that one in my stash.', 'Absolutely gorgeous vocabulary.', 'You\'ve done this before, huh?', 'Dictionary-shaking stuff!'],
  invalid: ['Hmm, not in my dictionary.', 'Is that... a word?', 'Nice try. Very creative.', 'I checked under the couch. Not a word.'],
  fire: ['Uh oh, an ember!', 'Something\'s smouldering...', 'Is it hot in here?'],
  danger: ['FLOOR IS LAVA! Use that ember!', 'Clear the bottom ember NOW!', 'Hot hot hot! Bottom row!'],
  scramble: ['Rummage rummage...', 'New letters! ...and some sparks. Oops.', 'Shuffled! Don\'t look at the embers.'],
  level: ['Level up! The embers are getting cheeky.', 'New level! Same raccoon.', 'Onward and wordward!'],
  bonus: ['THE BONUS WORD! I knew you could.', 'Bonus word, baby!'],
  over: ['Toasted. Good game though!', 'The floor won this time.', 'Smoked out! Run it back?'],
};
