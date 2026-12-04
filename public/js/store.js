// Everything is saved on this device only (localStorage).
const P = 'vowelplay.';
export const store = {
  get(k, d) { try { const v = localStorage.getItem(P + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(P + k, JSON.stringify(v)); } catch { /* storage full or blocked */ } },
  del(k) { try { localStorage.removeItem(P + k); } catch { /* ignore */ } },
};

export const freshStats = () => ({
  classic: { played: 0, best: 0, bestLevel: 0 },
  action: { played: 0, best: 0, bestLevel: 0 },
  words: 0, letters: 0, longest: '', bestWord: null, bonusWords: 0, sparksGrounded: 0,
  gems: { mint: 0, amber: 0, cobalt: 0, prism: 0 }, scrambles: 0, stashesDone: 0, firstPlayed: null,
});
