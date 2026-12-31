/* How strong you played.
   Performance: one game as a rating. It starts from your opponent's rating and moves with the result, your accuracy beside theirs and your clock beside theirs.
   Current rating: those numbers averaged over your last three weeks, the newest games counting most. The weights were chosen on past bullet games, by how well they foretell the next one.
   Game rating: your moves beside what is expected at your own rating, as Chess.com describes its number (its formula is not public).
   What is expected comes from a model (data/levels.json), fitted by scripts/fit_levels.py to games of players from under 300 to over 2800, all given the same quick Stockfish check. */
const Perf = {
  M: null, LEVELS: [400, 800, 1200, 1600, 2000, 2500], STEP: 50, LOW: 100, TOP: 3000, SHORT: 10,

  /* what every move's position asked of the player: [accuracy, winning chances before, change since the last move, ply, legal moves, check, captures, men, can recapture] */
  walk(g, grades = gradeGame(g)) {
    const b = new Chess(g.start), out = [[], []]; let took = false;
    for (let i = 0; i < grades.length && grades[i]; i++) {
      const L = b.moves({verbose: true}), chk = b.in_check() ? 1 : 0, men = b.fen().split(' ')[0].replace(/[^a-z]/gi, '').length, to = i && g.moves[i - 1].slice(2, 4);
      const sg = i % 2 ? -1 : 1, w = Score.win(sg * Score.cp(g.evals[i])), was = i ? Score.win(sg * Score.cp(g.evals[i - 1])) : w, m = b.move(uciMove(g.moves[i])); if (!m) break;
      out[i % 2].push([grades[i].acc, w, w - was, i, L.length, chk, L.filter(x => x.captured).length, men, took && L.some(x => x.to === to) ? 1 : 0]); took = !!m.captured;
    }
    return out;
  },
  /* the same thing as numbers for the model */
  row([, w, dw, ply, legal, chk, caps, men, rec], tc) {
    const k = [2, 10, 25, 75, 90, 98].filter(x => w >= x).length, p = ply / 2;
    return [1, ...[0, 1, 2, 4, 5, 6].map(j => +(k === j)), Math.exp(-p / 4), Math.exp(-p / 12), Math.min(p, 60) / 60, Math.log(legal) / 3.5, chk, Math.min(caps, 8) / 8, rec, +(dw >= 10), men / 32, +(tc === 'blitz'), +(tc === 'rapid')];
  },

  /* how players of any level would do with one side of this game: typical(r) is an accuracy in percent */
  side(rows, tc) {
    const M = this.M, own = rows.filter(r => r[4] > 1), P = own.map(r => { const x = this.row(r, tc); return [x.reduce((a, v, i) => a + v * M.base[i], 0), M.with.reduce((a, i, j) => a + x[i] * M.slope[j], 0)]; });
    const loss = r => { const t = this.t(r); return P.reduce((a, [b, s]) => a + 1 / (1 + Math.exp(-b - Math.min(s, M.cap) * t)), 0) / rows.length; };
    const typical = r => { const l = loss(r); return Math.min(99.5, 100 - M.to[0] * 100 * l - M.to[1] - M.to[2] * 10 / Math.sqrt(rows.length)); }, wide = r => M.sd[0] * Math.sqrt(loss(r) * 100 / rows.length) + M.sd[1];
    return {typical, z: (acc, r) => (acc - typical(r)) / wide(r)};
  },
  t(r) { const c = Math.max(this.LOW, Math.min(this.TOP, r)); return (1 - Math.exp(-c / this.M.bend)) / (1 - Math.exp(-this.TOP / this.M.bend)); },
  /* the share of games in which a player of that level is at least this accurate, in percent */
  share(z) { const Q = this.M.q, n = Q.length - 1; if (z <= Q[0]) return 99; if (z >= Q[n]) return 1; const i = Q.findIndex((q, j) => j && z < q); return Math.round(100 - 100 * (i - 1 + (z - Q[i - 1]) / (Q[i] - Q[i - 1])) / n); },

  /* acc: the accuracy from the quick check. Returns null for a game too short to say anything */
  rate(rows, tc, acc, rating) {
    if (!this.M || rows.length < this.SHORT || acc == null) return null;
    const s = this.side(rows, tc); let like = this.LOW;
    while (like < this.TOP && s.typical(like + this.STEP) <= acc) like += this.STEP;
    if (like < this.TOP && s.typical(like) < acc) { const a = s.typical(like), b = s.typical(like + this.STEP); like += this.STEP * (acc - a) / (b - a); }
    const near = v => Math.round(v / 10) * 10;
    return {like: near(like), game: rating > 0 ? near(Math.max(this.LOW, Math.min(3200, +rating + this.M.swing * (s.z(acc, +rating) - this.M.mid)))) : null, typ: this.LEVELS.map(r => Math.round(s.typical(r))), share: this.LEVELS.map(r => this.share(s.z(acc, r)))};
  },
  /* both players of a game. who: {color, tc, my, op}; acc: [yours, theirs] if the quick check was made before.
     gr and pl are your two ratings; lv: the opponent's two, then typical accuracy and share of games at every level */
  stats(g, who, acc) {
    const grades = g.grades || gradeGame(g), W = this.walk(g, grades), me = who.color === 'b' ? 1 : 0, [y, o] = [me, 1 - me].map((s, i) => this.rate(W[s], who.tc || 'blitz', acc ? acc[i] || null : gameAccuracy(grades, s), i ? who.op : who.my));
    return y ? {gr: y.game, pl: y.like, lv: [o?.game ?? 0, o?.like ?? 0, ...y.typ, ...y.share]} : {};
  },
  /* rating as text */
  often(n) { return n >= 95 ? 'nearly every game' : n < 3 ? 'almost no games' : n < 15 ? `1 of ${Math.round(100 / n)} games` : `${Math.round(n / 10)} of 10 games`; },

  /* ---- performance and current rating ---- */
  W: {res: 165, acc: 75, clk: 760, days: 21, half: 20, min: 30}, near: v => Math.round(v / 10) * 10,
  /* g: {op, my, res, gr}; lv: what stats() says about the opponent; clocks: seconds left after every move */
  perform(g, lv, clocks = []) {
    if (!(g.op > 0) || g.res == null) return null;
    const W = this.W, [m, o] = [0, 1].map(s => clocks.filter((c, i) => i % 2 === (g.color === 'b' ? 1 - s : s) && c != null)), k = Math.min(m.length, o.length, 25) - 1;
    const acc = lv?.[0] && g.gr && g.my > 0 ? ((g.gr - g.my) - (lv[0] - g.op)) / 270 : 0, clk = k >= 9 ? (m[k] - o[k]) / Math.max(m[0], 1) : 0;
    return Math.round(Math.max(100, +g.op + W.res * (2 * g.res - 1) + W.acc * acc + W.clk * clk));
  },
  mark(row) { if (row.raw) row.pf = this.perform(row, row.lv, row.raw.clocks) ?? undefined; },
  /* games: newest first. The rating at which results as good as these are expected */
  results(a) { const s = a.reduce((x, g) => x + g.res, 0); let lo = 0, hi = 4000; if (!s || s === a.length) return null; while (hi - lo > 1) { const r = (lo + hi) / 2; a.reduce((x, g) => x + 1 / (1 + 10 ** ((g.op - r) / 400)), 0) < s ? lo = r : hi = r; } return this.near(lo); },
  current(tc, games = Review.index.games) {
    const all = games.filter(g => g.tc === tc && g.pf), W = this.W; if (all.length < 20) return null;
    const a = all.filter((g, i) => i < W.min || g.end > all[0].end - W.days * 86400), w = a.map((g, i) => .5 ** (i / W.half)), sum = w.reduce((x, y) => x + y), now = a.reduce((x, g, i) => x + w[i] * g.pf, 0) / sum;
    const mean = a.reduce((x, g) => x + g.pf, 0) / a.length, sd = Math.sqrt(a.reduce((x, g) => x + (g.pf - mean) ** 2, 0) / a.length), wide = 1.28 * sd * Math.sqrt(w.reduce((x, y) => x + y * y, 0)) / sum, avg = f => a.reduce((x, g) => x + f(g), 0) / a.length;
    return {now: this.near(now), lo: this.near(now - wide), hi: this.near(now + wide), n: a.length, score: Math.round(100 * avg(g => g.res)), op: this.near(avg(g => +g.op)), my: a[0].my};
  },

  /* the report, first part: the ratings of both players */
  table(g, names) {
    const r = g.row; if (!g.lv) return g.moves.length < 2 * this.SHORT ? '<p class="help">This game is too short to say how strong it was.</p>' : ''; if (!r?.my) return '';
    const gr = r.gr ?? g.gr, pf = r.pf ?? this.perform({...r, gr}, g.lv, g.clocks), line = (t, a, b) => `<tr><th scope="row">${t}</th><td>${a || '–'}</td><td>${b || '–'}</td></tr>`;
    return `<table class="str"><thead><tr><th scope="col">Rating</th><th scope="col">${esc(names[0])}</th><th scope="col">${esc(names[1])}</th></tr></thead><tbody>${line('Performance', pf && this.near(pf), pf && this.near(Math.max(100, +r.my - (pf - r.op))))}${line('Game rating', gr, g.lv[0])}${line('Real rating', esc(r.my), esc(r.op))}</tbody></table>`;
  },
  /* second part: other players in the same positions. acc: your accuracy as shown; quick: the one these numbers were made with */
  others(g, names, acc, quick) {
    if (!g.lv) return ''; const n = this.LEVELS.length, typ = g.lv.slice(2, 2 + n).map(t => Math.max(1, Math.min(99, Math.round(t + acc - (quick || acc))))), share = g.lv.slice(2 + n), x = v => Math.max(0, Math.min(100, (v - 50) * 2)), best = share.at(-1);
    return `<h3>Other players in the same positions</h3><p class="help">A 2500 typically scores ${typ.at(-1)}% here. ${names[0]} scored ${acc}%, and a 2500 does at least that well in ${this.often(best)}.</p>`
      + `<div class="phases same">${this.LEVELS.map((l, i) => `<div><span>${l} player</span><i><b style="width:${x(typ[i])}%"></b><s style="left:${x(acc)}%"></s></i><em>${typ[i]}%</em><small>${this.often(share[i])}</small></div>`).reverse().join('')}</div><p class="help">Bar: typical accuracy. Line: ${names[0] === 'You' ? 'yours' : esc(names[0])}. On the right: how often that player is at least this accurate.</p>`
      + `<details class="help"><summary>How these are worked out</summary><p><b>Game rating</b> compares your moves with what is expected at your own rating, so over many games it averages out near your real one. That is how Chess.com describes its number. Its formula is secret, so the two will not match exactly.</p><p><b>Performance</b> starts from your opponent’s rating. It goes up or down with the result, your accuracy against theirs, and your clock against theirs. Your current rating on Home is the average of these over your last three weeks, with the newest games counting most.</p><p>The bars come from ${this.M.games.toLocaleString('en')} games by players from under 300 to over 2800.</p></details>`;
  },
  home() {
    const T = ['bullet', 'blitz', 'rapid'].map(t => [t, this.current(t), Review.index.games.filter(g => g.tc === t && g.op > 0).slice(0, 20)]).filter(([, l]) => l); if (!T.length) return '';
    const last = a => { const n = r => a.filter(g => g.res === r).length, p = this.results(a); return `Last 20: ${n(1)} won, ${n(.5)} drawn, ${n(0)} lost${p ? `, a ${p} performance` : ''}`; };
    return `<div class="box wide"><header><h2>Your current rating</h2></header><p>From your last three weeks at each speed, with the newest games counting most: who you played, your results, and your accuracy and clock against theirs.</p><div class="tally levels">${T.map(([t, l, a]) => `<button type="button" data-best="${t}"><span>${App.cap(t)}</span><b><i>${l.now}</i> likely ${l.lo}–${l.hi}</b><b>${l.my} on Chess.com</b><small>${l.n} games, ${l.score}% against ${l.op} on average</small><small>${last(a)}</small></button>`).join('')}</div></div>`;
  },
  /* games reviewed in this browser before these ratings existed */
  async backfill() {
    for (const g of Review.index.games.filter(g => g.raw && g.s && !g.lv)) {
      const d = Review.saved(g.id); if (!d) continue; await wait(30);
      const v = this.stats({moves: g.raw.moves, evals: d.e, best: d.b}, g, d.f.q); if (!v.lv) continue;
      Object.assign(d.f, v); Object.assign(g, v); this.mark(g); try { localStorage.setItem('review-' + g.id, JSON.stringify(d)); } catch (e) { /* no room: worked out again next time */ } Games.update(g);
    }
  }
};
