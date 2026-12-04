// Loads the curated word list built by tools/build-dictionary.mjs.
export class Dictionary {
  async load(base = 'data/') {
    let v = '';
    try {
      const meta = await fetch(base + 'meta.json', { cache: 'no-cache' }).then((r) => r.json());
      this.meta = meta;
      v = '?v=' + meta.built;
    } catch { /* offline or first load: fall back to whatever is cached */ }
    const [words, common] = await Promise.all([
      fetch(base + 'words.txt' + v).then((r) => r.text()),
      fetch(base + 'common.txt' + v).then((r) => r.text()),
    ]);
    this.list = words.split(/\r?\n/).filter(Boolean);
    this.set = new Set(this.list);
    this.common = common.split(/\r?\n/).filter(Boolean);
    return this;
  }
  has(w) { return this.set.has(w); }
  hasPrefix(p) {
    let lo = 0, hi = this.list.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (this.list[m] < p) lo = m + 1; else hi = m; }
    return lo < this.list.length && this.list[lo].startsWith(p);
  }
}
