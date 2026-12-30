/* Brilliant moves: the ones you played and the ones you missed.
   A brilliant move is a good sacrifice: you leave a knight or bigger to be taken, it is the best move or as good
   as it, you are not worse afterwards, and you were not already winning easily without it.
   scripts/find_brilliant.py has the same rule for the games that come with the site. */
const Brilliant = {
  PIECE: {n: 'Knight', b: 'Bishop', r: 'Rook', q: 'Queen'}, WORTH: {p: 1, n: 3, b: 3, r: 5, q: 9, k: 100}, NODES: 4e5,

  /* most material the side to move can win by capturing on sq */
  exchange(g, sq, moves, depth = 0) {
    const W = this.WORTH, caps = moves.filter(m => m.to === sq && m.captured); if (!caps.length || depth > 9) return 0;
    const m = caps.reduce((a, b) => W[b.piece] < W[a.piece] ? b : a), best = m.promotion ? {...m, promotion: 'q'} : m;
    g.move(best); const r = W[m.captured] + (m.promotion ? 8 : 0) - this.exchange(g, sq, g.moves({verbose: true}), depth + 1); g.undo();
    return Math.max(0, r);
  },
  /* the knight or bigger that this move leaves to be won: {sq, piece, take}, or null */
  offered(fen, uci) {
    const g = new Chess(fen), m = g.move(uciMove(uci)); if (!m || m.promotion || m.piece === 'k') return null;
    const paid = m.captured ? this.WORTH[m.captured] : 0, moves = g.moves({verbose: true}), me = m.color; let best = null;
    const hit = [...new Set(moves.filter(x => x.captured).map(x => x.to))].sort((a, b) => a[1] - b[1] || (a < b ? -1 : 1)); // a1, b1 ... h8, as the script does
    for (const sq of hit) {
      const p = g.get(sq); if (!p || p.color !== me || p.type === 'p') continue;
      const net = this.exchange(g, sq, moves) - paid; if (net < 2 || (best && net <= best.net)) continue;
      const t = moves.filter(x => x.to === sq && x.captured).reduce((a, b) => 'pnbrqk'.indexOf(b.piece) < 'pnbrqk'.indexOf(a.piece) ? b : a);
      best = {net, sq, piece: p.type, take: t.from + t.to + (t.promotion ? 'q' : '')};
    }
    return best;
  },

  /* 'full': real material stays given up, or it is mate. 'back': it returns with more. null: not brilliant. */
  verdict(r) {
    const win = Score.win; if (!r.took || r.alt == null || win(r.cp) < 45 || win(Math.max(r.best, r.cp)) - win(r.cp) > 2.5) return null;
    const mating = r.mate > 0 && r.piece >= 4 && !(r.altm > 0); // a rook or queen given up to force mate
    if (win(r.alt) > 90 && !mating) return null; // winning easily anyway
    if (r.kind === 'missed' && win(r.cp) - win(r.alt) < 5) return null; // an ordinary move was nearly as good
    return r.down >= 2 || r.mated || r.tmate > 0 ? 'full' : r.down <= -2 ? 'back' : null;
  },
  material(g, me) { let n = 0; for (const c of g.fen().split(' ')[0]) if (/[a-z]/i.test(c) && !/k/i.test(c)) n += this.WORTH[c.toLowerCase()] * ((c < 'a') === (me === 'w') ? 1 : -1); return n; },

  /* sacrifices worth asking Stockfish about, in a graded game */
  worth(g, side) {
    const out = [];
    for (let i = 6; i < g.moves.length; i++) {
      const a = g.evals[i], b = g.evals[i + 1]; if (i % 2 !== side || a == null || b == null) continue;
      const sg = i % 2 ? -1 : 1, was = Score.win(sg * Score.cp(a)), now = Score.win(sg * Score.cp(b)), todo = [];
      if (was - now < 5 && now >= 45) todo.push(['played', g.moves[i]]);
      if (g.best[i] && g.best[i] !== g.moves[i] && was - now >= 6 && was >= 48) todo.push(['missed', g.best[i]]);
      for (const [kind, move] of todo) { const o = this.offered(g.fens[i], move); if (o) out.push({kind, move, ply: i, loss: Math.round((was - now) * 10) / 10, ...o}); }
    }
    return out;
  },
  /* every brilliant move of one game, ready to show; null if it was interrupted */
  async find(eng, row, g) {
    const out = [], me = row.color, ask = async (fen, share, multipv = 1) => {
      const a = await eng.ask({fen, nodes: this.NODES * share, multipv, fresh: true}); if (!a) return null; const sg = fen.split(' ')[1] === 'w' ? 1 : -1;
      return a.lines.map(l => { const cp = sg * Score.cp(l.e); return {cp, mate: typeof l.e === 'string' ? Math.sign(cp) * (Math.abs(+l.e.slice(1)) || 1) : null, pv: l.pv}; });
    };
    for (const c of this.worth(g, me === 'w' ? 0 : 1)) {
      const fen = g.fens[c.ply], b = new Chess(fen), start = this.material(b, me), top = await ask(fen, 1, 2); if (!top) return null;
      const alt = top.find(l => l.pv[0] !== c.move), san = b.move(uciMove(c.move)).san.replace(/[+#]$/, ''); if (b.game_over()) continue;
      const after = await ask(b.fen(), .6); if (!after) return null; if (-after[0].cp < -80) continue;
      const taken = b.move(uciMove(c.take)); if (b.game_over()) continue;
      const t = await ask(b.fen(), .6); if (!t) return null; const z = new Chess(b.fen()); z.move(uciMove(t[0].pv[0]));
      const r = {kind: c.kind, piece: ' nbrq'.indexOf(c.piece) + 1, best: top[0].cp, alt: alt?.cp ?? null, altm: alt?.mate ?? null, cp: -after[0].cp, mate: after[0].mate == null ? null : -after[0].mate, took: c.take, down: start - this.material(z, me), tmate: t[0].mate, mated: z.in_checkmate()};
      const size = this.verdict(r); if (!size) continue;
      const pv = t[0].pv.slice(0, 5), last = g.moves[c.ply - 1], line = [c.move, c.take, ...pv.slice(0, pv.length - (pv.length + 1) % 2)];
      out.push({id: row.id + '-' + c.ply, gid: row.id, ply: c.ply, fen, before: g.fens[c.ply - 1], last, sol: c.kind === 'played' ? line : [c.move], ...(c.kind === 'missed' ? {line} : {san}), clk: g.clocks?.[c.ply], tc: row.tc, end: row.end, opp: row.opp, op: row.op,
        kind: 'sac', motif: this.PIECE[c.piece] + ' sacrifice', piece: r.piece, size, played: g.moves[c.ply], loss: Math.max(0, c.loss), mate: r.mate > 0 ? r.mate : 0, gain: 0, res: row.res, stars: size === 'full' ? 4 : 3, text: this.text(r, taken.san)});
    }
    return out;
  },
  /* why it works, in a sentence or two */
  text(r, take) {
    const n = this.PIECE[' nbrq'[r.piece - 1]].toLowerCase(), far = Math.abs(r.cp) > 9000 || Math.abs(r.alt) > 9000;
    return `${r.kind === 'played' ? 'You let' : 'It lets'} ${take} take the ${n}. ` + (r.mate > 0 ? `It forces mate ${r.mate === 1 ? 'on the next move' : 'in ' + r.mate + ' more moves'}. ` : r.size === 'back' || r.down <= -2 ? 'You win back more than you gave. ' : '')
      + (r.cp - r.alt > 60 ? `The next best move was ${far ? 'far' : ((r.cp - r.alt) / 100).toFixed(1) + ' pawns'} worse.` : 'It is as good as any other move, and much harder to see.');
  },

  /* ---- lists: the ones that come with the site, and the ones found in games you added ---- */
  list(kind) {
    const D = Tactics.data, mine = Review.index.games.filter(g => g.raw && g.x).flatMap(g => g.x.filter(p => !p.san === (kind === 'missed')));
    return mine.length ? [...mine, ...D[kind]] : D[kind];
  },
  SPANS: {7: 'Last 7 days', 14: 'Last 14 days', 30: 'Last 30 days', 0: 'Your whole career'},
  count(kind, days) { const from = days ? Review.index.games[0].end - days * 86400 : 0; return this.list(kind).filter(p => p.end > from).length; },
  /* the counts above the lists; each one is also a filter */
  tally(kind) {
    const now = kind === 'home' ? null : Sift.state(kind, 'new').age || '0', first = Review.index.games.at(-1);
    return `<div class="tally" role="group" aria-label="Brilliant moves by period">${Object.entries(this.SPANS).map(([d, t]) => `<button type="button" data-span="${d}" ${now == null ? '' : `aria-pressed="${now === d}"`}><span>${t}</span><b><i>${this.count('played', +d)}</i> played</b><b class="miss"><i>${this.count('missed', +d)}</i> missed</b></button>`).join('')}</div>` + (kind === 'home' ? '' : `
      <p class="rule">Counted since ${App.date(first.end)}, your first game. Brilliant means a good sacrifice of a knight or bigger, when you were not already winning easily. Chess.com has its own rule, so its count will differ.</p>`);
  },
  /* choose a period; from Home this opens the list */
  click(e, kind, draw) { const b = e.target.closest('[data-span]'); if (!b) return; const s = Sift.state(kind, 'new'); if (b.dataset.span === '0') delete s.age; else s.age = b.dataset.span; Store.save(); draw(); document.querySelector(`.tally [data-span="${b.dataset.span}"]`)?.focus({preventScroll: true}); }
};
