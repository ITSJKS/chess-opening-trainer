/* Two ratings for one game.
   Game rating: your moves beside what is expected at your own rating, as Chess.com describes its number (its formula is not public).
   Played like: the level whose players typically reach your accuracy when they face the same positions. Your own rating plays no part.
   The model (data/levels.json) was fitted by scripts/fit_levels.py to games of players from under 300 to over 2800, all given the same quick Stockfish check. */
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
  /* rating as text: the scale has two ends */
  text(v) { return !v ? '–' : v >= 2500 ? '2500+' : v < 400 ? 'Under 400' : String(v); },
  often(n) { return n >= 95 ? 'nearly every game' : n < 3 ? 'almost no games' : n < 15 ? `1 of ${Math.round(100 / n)} games` : `${Math.round(n / 10)} of 10 games`; },

  /* the report, first part: both ratings for both players */
  table(g, names) {
    const r = g.row; if (!g.lv) return g.moves.length < 2 * this.SHORT ? '<p class="help">This game is too short to say how strong it was.</p>' : '';
    const [ogr, opl] = g.lv, gr = r?.gr ?? g.gr, pl = r?.pl ?? g.pl, line = (t, a, b) => `<tr><th scope="row">${t}</th><td>${a}</td><td>${b}</td></tr>`;
    return `<table class="str"><thead><tr><th scope="col">Rating</th><th scope="col">${esc(names[0])}</th><th scope="col">${esc(names[1])}</th></tr></thead><tbody>${line('Played like', this.text(pl), this.text(opl))}${r?.my ? line('Game rating', gr || '–', ogr || '–') + line('Real rating', esc(r.my), esc(r.op || '–')) : ''}</tbody></table>`;
  },
  /* second part: other players in the same positions. acc: your accuracy as shown; quick: the one these numbers were made with */
  others(g, names, acc, quick) {
    if (!g.lv) return ''; const n = this.LEVELS.length, typ = g.lv.slice(2, 2 + n).map(t => Math.max(1, Math.min(99, Math.round(t + acc - (quick || acc))))), share = g.lv.slice(2 + n), x = v => Math.max(0, Math.min(100, (v - 50) * 2)), best = share.at(-1);
    return `<h3>Other players in the same positions</h3><p class="help">A 2500 typically scores ${typ.at(-1)}% here. ${names[0]} scored ${acc}%, and a 2500 does at least that well in ${this.often(best)}.</p>`
      + `<div class="phases same">${this.LEVELS.map((l, i) => `<div><span>${l} player</span><i><b style="width:${x(typ[i])}%"></b><s style="left:${x(acc)}%"></s></i><em>${typ[i]}%</em><small>${this.often(share[i])}</small></div>`).reverse().join('')}</div><p class="help">Bar: typical accuracy. Line: ${names[0] === 'You' ? 'yours' : esc(names[0])}. On the right: how often that player is at least this accurate.</p>`
      + `<details class="help"><summary>How these are worked out</summary><p><b>Game rating</b> compares your moves with what is expected at your own rating, so over many games it averages out near your real one. That is how Chess.com describes its number. Its formula is secret, so the two will not match exactly.</p><p><b>Played like</b> ignores your rating. It is the level whose players typically reach your accuracy in positions as hard as these, learned from ${this.M.games.toLocaleString('en')} games by players from under 300 to over 2800.</p><p>One game is a small sample, so single results jump around a lot. Look at the middle of many games to see your level.</p></details>`;
  },
  /* the middle of many games: far steadier than any single one */
  level(tc, n = 100) {
    const a = Review.index.games.filter(g => g.tc === tc && g.pl).slice(0, n); if (a.length < 20) return null;
    const v = a.map(g => g.pl).sort((x, y) => x - y), k = v.length >> 1; return {n: a.length, like: Math.round((v.length % 2 ? v[k] : (v[k - 1] + v[k]) / 2) / 10) * 10, my: a[0].my};
  },
  home() {
    const T = ['bullet', 'blitz', 'rapid'].map(t => [t, this.level(t)]).filter(([, l]) => l); if (!T.length) return '';
    return `<div class="box wide"><header><h2>How strong you play</h2></header><p>The level whose players typically match your accuracy in the same positions. This is the middle of your last 100 games at each speed, because a single game jumps around too much.</p><div class="tally levels">${T.map(([t, l]) => `<button type="button" data-best="${t}"><span>${App.cap(t)}, last ${l.n} games</span><b><i>${this.text(l.like)}</i> played like</b><b>${l.my} real rating</b></button>`).join('')}</div></div>`;
  },
  /* games reviewed in this browser before these ratings existed */
  async backfill() {
    for (const g of Review.index.games.filter(g => g.raw && g.s && !g.lv)) {
      const d = Review.saved(g.id); if (!d) continue; await wait(30);
      const v = this.stats({moves: g.raw.moves, evals: d.e, best: d.b}, g, d.f.q); if (!v.lv) continue;
      Object.assign(d.f, v); Object.assign(g, v); try { localStorage.setItem('review-' + g.id, JSON.stringify(d)); } catch (e) { /* no room: worked out again next time */ } Games.update(g);
    }
  }
};
