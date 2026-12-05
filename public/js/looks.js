/* ---------- looks: avatars, outfits and themes ----------
   Everything a player can unlock, with its art and price. Coins (main.js, shop()) buy them;
   some can only be earned by filling a stash (REWARD_AT words found).

   Art is drawn in the robot's own coordinates (robot.js): the head is about x 13-107, y 20-84,
   its face screen x 22-98, y 29-75, the body x 40-80, y 88-115, hands at (27,111) and (93,111).
   An avatar swaps the head, body, arms and extras but keeps the expressive eyes and mouth
   (.rb-look) and the chest LEDs (the combo battery). */

// ---------- avatars ----------
// eye: fixed colour for eyes (null: they follow the mood, like Sprocket's screen)
// mouth / pip: colours for the mouth and the dot in wide eyes, if different from the eyes
const metal = 'url(#rbMetal)';
export const AVATARS = {
  sprocket: {
    name: 'Sprocket', blurb: 'The original hover-bot.', price: 0,
    arm: '#8790b0', hand: metal, handLine: '#7a83a4',
    neck: '<rect x="54" y="80" width="12" height="10" rx="2" fill="#8790b0"/>',
    back: '<rect x="5" y="44" width="10" height="18" rx="4" fill="#8790b0"/><rect x="105" y="44" width="10" height="18" rx="4" fill="#8790b0"/>',
    shell: `<rect x="13" y="20" width="94" height="64" rx="21" fill="${metal}" stroke="#7a83a4" stroke-width="2.5"/>
      <rect class="rb-screen" x="22" y="29" width="76" height="46" rx="13" fill="url(#rbScreen)"/>
      <rect class="rb-glare" x="27" y="32" width="26" height="5" rx="2.5" fill="#fff" opacity=".08"/>`,
    body: `<rect x="40" y="88" width="40" height="27" rx="11" fill="${metal}" stroke="#7a83a4" stroke-width="2"/>`,
    antenna: true, thrust: true,
  },
  dog: {
    name: 'Biscuit', blurb: 'A very good dog. The best, honestly.', price: 600,
    eye: '#2a1a10', pip: '#fff',
    arm: '#b57a45', hand: '#c98b55', handLine: '#8a5a32',
    neck: '<rect x="54" y="80" width="12" height="10" rx="2" fill="#b57a45"/>',
    behind: '<path class="sk-tail" d="M80 104 Q96 100 99 86" stroke="#c98b55" stroke-width="6" fill="none" stroke-linecap="round"/>',
    shell: `<rect x="13" y="20" width="94" height="64" rx="28" fill="#c98b55" stroke="#8a5a32" stroke-width="2.5"/>
      <rect class="rb-screen" x="25" y="31" width="70" height="47" rx="21" fill="#f3dcbf"/>
      <ellipse cx="76" cy="49" rx="12" ry="11" fill="#e3b583"/>
      <ellipse cx="60" cy="60.5" rx="5.2" ry="3.6" fill="#2a1a10"/>`,
    front: `<path d="M24 24 Q3 22 4 50 Q6 70 19 65 Q24 48 33 29 Z" fill="#7a4a2a"/>
      <path d="M96 24 Q117 22 116 50 Q114 70 101 65 Q96 48 87 29 Z" fill="#7a4a2a"/>`,
    body: '<rect x="40" y="88" width="40" height="27" rx="13" fill="#c98b55" stroke="#8a5a32" stroke-width="2"/>',
  },
  cat: {
    name: 'Mittens', blurb: 'Knocks letters off the board when bored.', price: 600,
    eye: '#2f6b3f', pip: '#fff',
    arm: '#6f7287', hand: '#ecebf3', handLine: '#6f7287',
    neck: '<rect x="54" y="80" width="12" height="10" rx="2" fill="#6f7287"/>',
    behind: '<path class="sk-tail" d="M80 108 Q102 112 101 92 Q100 80 92 83" stroke="#8d8fa3" stroke-width="6" fill="none" stroke-linecap="round"/>',
    back: `<path d="M17 36 L21 1 L47 22 Z" fill="#8d8fa3" stroke="#5d6075" stroke-width="2.5" stroke-linejoin="round"/><path d="M24 27 L25 10 L38 21 Z" fill="#ffb3cf"/>
      <path d="M103 36 L99 1 L73 22 Z" fill="#8d8fa3" stroke="#5d6075" stroke-width="2.5" stroke-linejoin="round"/><path d="M96 27 L95 10 L82 21 Z" fill="#ffb3cf"/>`,
    shell: `<rect x="13" y="20" width="94" height="64" rx="27" fill="#8d8fa3" stroke="#5d6075" stroke-width="2.5"/>
      <rect class="rb-screen" x="24" y="30" width="72" height="48" rx="22" fill="#ecebf3"/>
      <path d="M55.5 59 L64.5 59 L60 63.5 Z" fill="#ff8fb5"/>`,
    over: '<g stroke="#7b7e94" stroke-width="1.6" stroke-linecap="round"><path d="M30 62 L13 59"/><path d="M30 66 L13 69"/><path d="M90 62 L107 59"/><path d="M90 66 L107 69"/></g>',
    body: '<rect x="40" y="88" width="40" height="27" rx="13" fill="#8d8fa3" stroke="#5d6075" stroke-width="2"/>',
  },
  ghost: {
    name: 'Boo', blurb: 'Spooky. Mostly harmless. Loves long words.', price: 500,
    eye: '#2a2140', pip: '#fff', panel: '#e2e0f4',
    arm: '#e4e2f6', hand: '#f6f5ff', handLine: '#cfcde6',
    body: '<path d="M18 52 L18 113 Q25 122 32 113 Q39 104 46 113 Q53 122 60 113 Q67 104 74 113 Q81 122 88 113 Q95 104 102 113 L102 52 Z" fill="#f6f5ff" stroke="#cfcde6" stroke-width="2"/>',
    shell: '<path class="rb-screen" d="M18 76 Q18 16 60 16 Q102 16 102 76 Z" fill="#f6f5ff"/><path d="M18 76 Q18 16 60 16 Q102 16 102 76" fill="none" stroke="#cfcde6" stroke-width="2.5"/>',
  },
  dragon: {
    name: 'Ember', blurb: 'Breathes fire. Mostly into its jet.', price: 900,
    eye: '#ffd34d', pip: '#5a2a00', glow: true,
    arm: '#2f8a5a', hand: '#3fae74', handLine: '#24704a',
    neck: '<rect x="54" y="80" width="12" height="10" rx="2" fill="#2f8a5a"/>',
    behind: `<path d="M42 93 L13 72 L18 86 L7 88 L22 99 Z" fill="#2f8a5a" stroke="#24704a" stroke-width="2" stroke-linejoin="round"/>
      <path d="M78 93 L107 72 L102 86 L113 88 L98 99 Z" fill="#2f8a5a" stroke="#24704a" stroke-width="2" stroke-linejoin="round"/>
      <path class="sk-tail" d="M78 111 Q99 119 104 103" stroke="#3fae74" stroke-width="6" fill="none" stroke-linecap="round"/><path d="M100 99 L111 96 L105 107 Z" fill="#ff8a3d"/>`,
    back: `<path d="M29 27 Q20 6 33 -1 Q31 12 42 22 Z" fill="#f3e3b0" stroke="#bfa86a" stroke-width="2"/>
      <path d="M91 27 Q100 6 87 -1 Q89 12 78 22 Z" fill="#f3e3b0" stroke="#bfa86a" stroke-width="2"/>
      <path d="M49 22 L54.5 11 L60 22 L65.5 11 L71 22 Z" fill="#ff8a3d"/>`,
    shell: `<rect x="13" y="20" width="94" height="64" rx="24" fill="#3fae74" stroke="#24704a" stroke-width="2.5"/>
      <rect class="rb-screen" x="22" y="29" width="76" height="46" rx="14" fill="#173a29"/>
      <circle cx="54" cy="79.5" r="1.8" fill="#24704a"/><circle cx="66" cy="79.5" r="1.8" fill="#24704a"/>`,
    body: '<rect x="40" y="88" width="40" height="27" rx="12" fill="#3fae74" stroke="#24704a" stroke-width="2"/>',
    thrust: true,
  },
  alien: {
    name: 'Zib', blurb: 'Came for the words. Stayed for the sparks.', price: 750,
    eye: '#b6ff6a', pip: '#13261a', glow: true,
    arm: '#5aa33a', hand: '#9be564', handLine: '#5aa33a',
    neck: '<rect x="54" y="80" width="12" height="10" rx="2" fill="#5aa33a"/>',
    back: `<path d="M42 22 Q36 8 30 2" stroke="#5aa33a" stroke-width="3" fill="none" stroke-linecap="round"/><circle class="sk-bob" cx="30" cy="2" r="5" fill="#d9ff9e"/>
      <path d="M78 22 Q84 8 90 2" stroke="#5aa33a" stroke-width="3" fill="none" stroke-linecap="round"/><circle class="sk-bob" cx="90" cy="2" r="5" fill="#d9ff9e"/>`,
    shell: `<path d="M13 50 Q13 16 60 16 Q107 16 107 50 Q107 85 60 86 Q13 85 13 50 Z" fill="#9be564" stroke="#5aa33a" stroke-width="2.5"/>
      <ellipse class="rb-screen" cx="60" cy="53" rx="39" ry="25" fill="#13261a"/>`,
    body: '<rect x="40" y="88" width="40" height="27" rx="12" fill="#9be564" stroke="#5aa33a" stroke-width="2"/>',
    thrust: true,
  },
  panda: {
    name: 'Bamboo', blurb: 'Eats bamboo, spells banjo.', price: 700,
    eye: '#ffffff', mouth: '#222', pip: '#222',
    arm: '#222', hand: '#222', handLine: '#000',
    neck: '<rect x="54" y="80" width="12" height="10" rx="2" fill="#222"/>',
    back: '<circle cx="23" cy="25" r="12" fill="#222"/><circle cx="97" cy="25" r="12" fill="#222"/>',
    shell: `<rect x="13" y="20" width="94" height="64" rx="29" fill="#f7f7f7" stroke="#cfcfcf" stroke-width="2.5"/>
      <rect class="rb-screen" x="22" y="29" width="76" height="46" rx="13" fill="none"/>
      <ellipse cx="45" cy="51" rx="12" ry="14" fill="#222" transform="rotate(-18 45 51)"/>
      <ellipse cx="75" cy="51" rx="12" ry="14" fill="#222" transform="rotate(18 75 51)"/>
      <ellipse cx="60" cy="62" rx="4.2" ry="2.8" fill="#222"/>`,
    body: '<rect x="40" y="88" width="40" height="27" rx="13" fill="#f7f7f7" stroke="#cfcfcf" stroke-width="2"/>',
  },
};

// ---------- outfits: one hat, one face piece and one neck piece at a time ----------
const flower = (x, y, c) => [0, 72, 144, 216, 288].map((a) => {
  const r = (a * Math.PI) / 180;
  return `<circle cx="${(x + Math.cos(r) * 3.4).toFixed(1)}" cy="${(y + Math.sin(r) * 3.4).toFixed(1)}" r="3.1" fill="${c}"/>`;
}).join('') + `<circle cx="${x}" cy="${y}" r="2.3" fill="#ffe45c"/>`;

export const OUTFITS = {
  // hats (drawn on top of the head; some hide the antenna)
  party:     { slot: 'hat', name: 'Party hat', price: 150, hideAntenna: true,
    art: '<path d="M44 24 L60 -8 L76 24 Z" fill="#ff6bb5"/><path d="M50 12 H70 M47 18 H73" stroke="#ffe45c" stroke-width="3"/><circle cx="60" cy="-8" r="4.5" fill="#ffe45c"/>' },
  tophat:    { slot: 'hat', name: 'Top hat', price: 300, hideAntenna: true,
    art: '<rect x="32" y="17" width="56" height="7" rx="3.5" fill="#1d1d28"/><rect x="42" y="-6" width="36" height="25" rx="3" fill="#2a2a38"/><rect x="42" y="10" width="36" height="5" fill="#d64545"/>' },
  propeller: { slot: 'hat', name: 'Propeller cap', price: 250, hideAntenna: true,
    art: '<path d="M24 28 Q26 2 60 0 L60 28 Z" fill="#ff5c5c"/><path d="M60 0 Q94 2 96 28 L60 28 Z" fill="#4f7dff"/><rect x="22" y="24" width="76" height="6" rx="3" fill="#ffd34d"/><path d="M60 1 V-6" stroke="#555" stroke-width="2.5"/><g class="sk-prop"><ellipse cx="50" cy="-7" rx="10" ry="2.6" fill="#ffd34d"/><ellipse cx="70" cy="-7" rx="10" ry="2.6" fill="#4fd8ff"/></g>' },
  crown:     { slot: 'hat', name: 'Crown', price: 700, hideAntenna: true,
    art: '<path d="M36 24 L36 4 L47 14 L60 -2 L73 14 L84 4 L84 24 Z" fill="#ffc94a" stroke="#c98d12" stroke-width="2" stroke-linejoin="round"/><circle cx="60" cy="15" r="3.5" fill="#ff4f7a"/><circle cx="46" cy="19" r="2.5" fill="#4fd8ff"/><circle cx="74" cy="19" r="2.5" fill="#4fd8ff"/>' },
  dogears:   { slot: 'hat', name: 'Floppy ears', reward: 'dogs',
    art: '<path d="M24 24 Q3 22 4 50 Q6 70 19 65 Q24 48 33 29 Z" fill="#7a4a2a"/><path d="M96 24 Q117 22 116 50 Q114 70 101 65 Q96 48 87 29 Z" fill="#7a4a2a"/>' },
  catears:   { slot: 'hat', name: 'Cat ears', reward: 'cats',
    art: '<path d="M17 36 L21 1 L47 22 Z" fill="#3b3b4a" stroke="#22222c" stroke-width="2" stroke-linejoin="round"/><path d="M24 27 L25 10 L38 21 Z" fill="#ffb3cf"/><path d="M103 36 L99 1 L73 22 Z" fill="#3b3b4a" stroke="#22222c" stroke-width="2" stroke-linejoin="round"/><path d="M96 27 L95 10 L82 21 Z" fill="#ffb3cf"/>' },
  chef:      { slot: 'hat', name: 'Chef hat', reward: 'sweets', hideAntenna: true,
    art: '<g fill="#fafafa" stroke="#d9d9d9" stroke-width="1.5"><circle cx="44" cy="4" r="10"/><circle cx="76" cy="4" r="10"/><circle cx="60" cy="-2" r="12"/></g><rect x="38" y="6" width="44" height="18" rx="3" fill="#fafafa" stroke="#d9d9d9" stroke-width="1.5"/>' },
  wizard:    { slot: 'hat', name: 'Wizard hat', reward: 'myth', hideAntenna: true,
    art: '<ellipse cx="60" cy="22" rx="38" ry="5.5" fill="#4b3aa8"/><path d="M40 22 Q52 8 58 -12 Q64 -2 80 22 Z" fill="#5b46c8"/><path d="M52 9 l1.5 3 3.2.4 -2.3 2.2 .6 3.2 -3-1.5 -3 1.5 .6-3.2 -2.3-2.2 3.2-.4 Z" fill="#ffe45c"/><circle cx="64" cy="2" r="1.6" fill="#ffe45c"/>' },
  headphones:{ slot: 'hat', name: 'Headphones', reward: 'music',
    art: '<path d="M12 46 Q12 2 60 2 Q108 2 108 46" stroke="#2b2b38" stroke-width="6" fill="none"/><rect x="2" y="38" width="16" height="26" rx="7" fill="#ff5c8a"/><rect x="102" y="38" width="16" height="26" rx="7" fill="#ff5c8a"/>' },
  flowers:   { slot: 'hat', name: 'Flower crown', reward: 'flowers',
    art: '<path d="M22 30 Q60 4 98 30" stroke="#3fae74" stroke-width="3" fill="none"/>' + flower(26, 26, '#ff8fc0') + flower(42, 18, '#fff') + flower(60, 15, '#b07bff') + flower(78, 18, '#fff') + flower(94, 26, '#ff8fc0') },
  beanie:    { slot: 'hat', name: 'Beanie', reward: 'wardrobe', hideAntenna: true,
    art: '<path d="M22 30 Q24 4 60 2 Q96 4 98 30 Z" fill="#e05a5a"/><rect x="20" y="24" width="80" height="9" rx="4.5" fill="#b94040"/><circle cx="60" cy="-1" r="6" fill="#ffd9d9"/>' },
  // face
  shades:    { slot: 'face', name: 'Shades', price: 200,
    art: '<rect x="32" y="42" width="26" height="17" rx="7" fill="#101018"/><rect x="62" y="42" width="26" height="17" rx="7" fill="#101018"/><path d="M58 48 H62" stroke="#101018" stroke-width="3"/><path d="M36 46 H45 M66 46 H75" stroke="#fff" stroke-width="2" opacity=".35"/>' },
  specs:     { slot: 'face', name: 'Specs', price: 150,
    art: '<g fill="none" stroke="#2b2b38" stroke-width="3"><circle cx="45" cy="51" r="11"/><circle cx="75" cy="51" r="11"/><path d="M56 50 Q60 47 64 50"/></g>' },
  monocle:   { slot: 'face', name: 'Monocle', price: 250,
    art: '<circle cx="75" cy="51" r="12" fill="#fff" fill-opacity=".08" stroke="#ffc94a" stroke-width="3"/><path d="M86 56 Q94 70 90 84" stroke="#ffc94a" stroke-width="1.4" fill="none"/>' },
  mustache:  { slot: 'face', name: 'Mustache', price: 120,
    art: '<path d="M44 66 Q50 58 60 63 Q70 58 76 66 Q70 64 60 67 Q50 64 44 66 Z" fill="#5a3b22"/>' },
  // neck
  bowtie:    { slot: 'neck', name: 'Bow tie', price: 100,
    art: '<path d="M47 84 L59 90 L47 96 Z" fill="#e84a5f"/><path d="M73 84 L61 90 L73 96 Z" fill="#e84a5f"/><circle cx="60" cy="90" r="3.6" fill="#b83246"/>' },
  bandana:   { slot: 'neck', name: 'Bandana', price: 120,
    art: '<path d="M43 86 L77 86 L60 99 Z" fill="#e0453a"/><circle cx="54" cy="89.5" r="1.5" fill="#fff"/><circle cx="66" cy="89.5" r="1.5" fill="#fff"/><circle cx="60" cy="94" r="1.5" fill="#fff"/>' },
  scarf:     { slot: 'neck', name: 'Scarf', price: 150,
    art: '<rect x="38" y="84" width="44" height="8" rx="4" fill="#2fbf8a"/><rect x="74" y="88" width="8" height="18" rx="3" fill="#25a476"/>' },
};

// ---------- themes: the colours of the whole game ----------
// The background hue drifts a little each level, within base .. base + swing.
export const THEMES = {
  midnight: { name: 'Midnight', price: 0, base: 225, swing: 80, accent: '#8d6bff', accent2: '#6a49ee' },
  ocean:    { name: 'Deep Sea', reward: 'ocean', base: 180, swing: 35, accent: '#2ec4ff', accent2: '#1a8fd0' },
  nebula:   { name: 'Nebula', reward: 'space', base: 255, swing: 70, accent: '#c07bff', accent2: '#9a4cf0' },
  sunset:   { name: 'Sunset', price: 300, base: 335, swing: 45, accent: '#ff7a59', accent2: '#e0503a' },
  forest:   { name: 'Forest', price: 300, base: 110, swing: 45, accent: '#3fcf8a', accent2: '#22a86a' },
  candy:    { name: 'Candy', price: 300, base: 295, swing: 45, accent: '#ff6bd6', accent2: '#d94ab5' },
  gold:     { name: 'Gold Rush', price: 500, base: 28, swing: 18, accent: '#ffb83d', accent2: '#e08f12' },
};

// Finding this many words in a stash (or all of it, if it's smaller) earns its reward.
export const REWARD_AT = 20;
export const rewardNeed = (stash) => Math.min(REWARD_AT, stash.words.length);

// Everything that can be owned, by id: { kind: 'avatar' | 'outfit' | 'theme', ... }
export const ITEMS = Object.fromEntries([
  ...Object.entries(AVATARS).map(([id, v]) => [id, { ...v, id, kind: 'avatar' }]),
  ...Object.entries(OUTFITS).map(([id, v]) => [id, { ...v, id, kind: 'outfit' }]),
  ...Object.entries(THEMES).map(([id, v]) => [id, { ...v, id, kind: 'theme' }]),
]);
export const FREE = Object.values(ITEMS).filter((i) => i.price === 0).map((i) => i.id);
