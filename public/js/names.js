// Leaderboard names: made from the player's random id, never typed by anyone, so nothing
// rude or personal can show up on the board. Shared by the game and the collector (worker/).
const ADJ = ['Zippy', 'Sparky', 'Plucky', 'Brave', 'Clever', 'Swift', 'Jolly', 'Nimble', 'Bright', 'Lucky',
  'Witty', 'Bouncy', 'Cosmic', 'Turbo', 'Mighty', 'Snappy', 'Cheery', 'Fuzzy', 'Shiny', 'Dapper'];
const NOUN = ['Bolt', 'Gear', 'Cog', 'Widget', 'Diode', 'Circuit', 'Socket', 'Rotor', 'Pixel', 'Volt',
  'Comet', 'Otter', 'Falcon', 'Badger', 'Lynx', 'Panda', 'Gecko', 'Koala', 'Robin', 'Beacon'];

function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; }

export function playerName(pid) {
  const h = hash(String(pid));
  return `${ADJ[h % ADJ.length]} ${NOUN[Math.floor(h / ADJ.length) % NOUN.length]} ${10 + (Math.floor(h / 400) % 90)}`;
}
