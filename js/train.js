/* Puzzle training: which puzzle comes next, what each one is rated, and your own puzzle rating. */
const Train = {
  START: 1000, REPEAT: .15, KEEP: 300,
  get s() { return Store.s.pz ??= {r: this.START, n: 0, ok: 0, best: this.START, h: [], last: []}; },

  /* A puzzle's rating comes from its difficulty (0 to 100), so an easy mate in 1 is about 650 and the hardest about 1900. */
  of: p => Math.round((600 + 14 * (p.diff ?? p.stars * 15)) / 10) * 10,
  expect(p, r = this.s.r) { return 1 / (1 + 10 ** ((this.of(p) - r) / 400)); },

  /* A random one: mostly puzzles you have never tried, sometimes one that is due again. Those near your rating come up more. */
  pick(pool, cur, rnd = Math.random) {
    const now = Date.now(), last = new Set(this.s.last), st = p => Store.peek('t', p.id), off = pool.filter(p => p !== cur);
    let a = off.filter(p => !last.has(p.id)); if (!a.length) a = off; if (!a.length) return pool[0];
    const fresh = a.filter(p => !st(p).seen), due = a.filter(p => st(p).seen && st(p).due <= now);
    a = fresh.length && (!due.length || rnd() >= this.REPEAT) ? fresh : due.length ? due : a;
    const w = a.map(p => .25 + Math.exp(-(((this.of(p) - this.s.r) / 350) ** 2))); let x = rnd() * w.reduce((s, v) => s + v, 0);
    return a.find((_, i) => (x -= w[i]) < 0) || a[a.length - 1];
  },
  /* the last 20 shown do not come straight back, even if you skipped them */
  shown(p) { const s = this.s; s.last = [p.id, ...s.last.filter(id => id !== p.id)].slice(0, 20); Store.save(); },

  /* The first try decides. Big steps for your first 30 puzzles, then smaller; one you have seen before counts a quarter. */
  settle(p, won) {
    const s = this.s, again = Store.peek('t', p.id).seen > 0, k = (s.n < 10 ? 80 : s.n < 30 ? 40 : 20) * (again ? .25 : 1);
    const d = (won ? 1 : -1) * Math.max(1, Math.round(k * Math.abs((won ? 1 : 0) - this.expect(p)))), was = s.r;
    const day = new Date().toDateString(); if (s.day !== day) Object.assign(s, {day, from: was, dn: 0, dk: 0});
    s.r = Math.max(100, was + d); s.best = Math.max(s.best, s.r); s.n++; s.dn++; if (won) { s.ok++; s.dk++; }
    s.h = [...s.h, s.r].slice(-this.KEEP); Store.grade('t', p.id, won); // also saves
    return s.r - was;
  },

  sign: d => (d > 0 ? '+' : d < 0 ? '−' : '±') + Math.abs(d),
  badge(d) { return `<b>${this.s.r}</b>${d == null ? '' : `<i class="${d > 0 ? 'up' : 'dn'}">${this.sign(d)}</i>`}<small>your rating</small>`; },

  /* the strip above every list of puzzles */
  strip(pool) {
    const s = this.s, today = s.day === new Date().toDateString(), left = pool.filter(p => !Store.peek('t', p.id).seen).length, v = [this.START, ...s.h].slice(-60), lo = Math.min(...v), hi = Math.max(...v, lo + 1);
    const line = v.length > 2 ? `<svg viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true"><polyline points="${v.map((r, i) => `${(100 * i / (v.length - 1)).toFixed(1)},${(28 - 26 * (r - lo) / (hi - lo)).toFixed(1)}`).join(' ')}"/></svg>` : '';
    const text = !s.n ? 'Solve on your first try and it goes up. A wrong move, a hint or the solution takes it down.'
      : `${today ? `Today ${this.sign(s.r - s.from)}, ${s.dk} of ${s.dn} right first time. ` : ''}Best ${s.best}. ${s.n} ${s.n === 1 ? 'puzzle' : 'puzzles'} so far.`;
    return `<div class="prating"><div><small>Your puzzle rating</small><b>${s.r}</b></div><p>${text}<br>Training is in random order. ${left ? `${left} here you haven't tried yet.` : 'You have tried every puzzle here.'}</p>${line}</div>`;
  }
};
