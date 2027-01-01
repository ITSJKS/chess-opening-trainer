/* Home: what is costing you points right now, and what to train next. */
const Home = {
  speed: null,
  init() {
    const n = {}; for (const g of Review.index.games.slice(0, 100)) n[g.tc] = (n[g.tc] || 0) + 1;
    this.speed = Object.entries(n).sort((a, b) => b[1] - a[1])[0][0];
    $('home').addEventListener('click', e => { const b = e.target.closest('[data-speed]'); if (b) { this.speed = b.dataset.speed; this.render(); } Brilliant.click(e, 'played', () => App.go('puzzles/played')); const p = e.target.closest('[data-best]'); if (p) { Sift.clear('games'); Object.assign(Sift.state('games', 'end'), {tc: p.dataset.best, sort: 'pf', dir: -1}); Store.save(); $('g-q').value = ''; App.go('games'); } const f = e.target.closest('[data-thrown]'); if (f) { Sift.clear('games'); Sift.set('games', 'what', 'thrown'); $('g-q').value = ''; } });
  },
  avg: a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0,

  render() {
    const G = Review.index.games, R = G.filter(g => g.s), L = R.slice(0, 100), up = L.filter(g => g.up), lost = up.filter(g => g.res === 0), time = lost.filter(g => g.end_by === 'timeout').length;
    const why = lost.length ? `${time} of those ${lost.length} ended on the clock. The dot is where each win slipped; open one to see the move.` : 'Every winning position turned into points. Keep it up.';
    const tile = g => `<a class="slip" href="#game/${esc(g.id)}/${g.slip}">${Draw.shape(g)}<b>${esc(g.opp)}</b><small>${{timeout: 'Lost on time', checkmated: 'Checkmated', resigned: 'You resigned', abandoned: 'You left'}[g.end_by] || 'Lost'}, move ${Math.ceil(g.slip / 2)}</small></a>`;
    const now = Date.now(), T = Tactics.data, todo = a => a.filter(p => !Store.peek('t', p.id).box), gems = Brilliant.list('missed'), due = [...T.mates, ...T.puzzles, ...gems].filter(p => { const r = Store.peek('t', p.id); return r.seen && r.due <= now; });
    const mates = todo(T.mates), combos = todo(T.puzzles), shine = todo(gems), mix = App.puzzles.sets.mix.items, any = (a, k, t, d) => { const p = a.length && Train.pick(a); return p && job(`#puzzle/${p.id}/${k}`, p, t, d); }, les = Endgames.data.lessons.find(l => !Endgames.known(l)), op = [...Openings.data.openings].filter(o => o.stat.n > 100).sort((a, b) => a.stat.score - b.stat.score)[0];
    const job = (href, p, t, d) => `<a class="job" href="${href}">${Draw.mini(p.fen, p.fen.split(' ')[1] === 'b', p.last)}<span><b>${t}</b><small>${d}</small></span></a>`;
    const jobs = [any(mix, 'mix', 'Random puzzles', `You are rated ${Train.s.r}. ${mix.filter(p => !Store.peek('t', p.id).seen).length} still new to you`),
      any(due, 'mix', `Repeat ${due.length} ${due.length === 1 ? 'puzzle' : 'puzzles'}`, 'You have seen these before. Now make them stick.'),
      any(mates, 'mates', 'Mates you missed', `${mates.length} left to solve`), any(combos, 'puzzles', 'Combinations you missed', `${combos.length} left to solve`),
      any(shine, 'missed', 'Brilliant moves you missed', `${shine.length} left to find`),
      les && job('#lesson/' + les.id, les, 'Endgame: ' + les.name.toLowerCase(), `${Endgames.data.lessons.filter(l => Endgames.known(l)).length} of ${Endgames.data.lessons.length} lessons learned`),
      op && job('#opening/' + op.id, {fen: Openings.face(op)}, op.name, `You score ${op.stat.score}% here, your weakest opening`)].filter(Boolean);
    const S = G.filter(g => g.tc === this.speed).slice(0, 600).reverse(), blocks = []; for (let i = S.length % 50; i < S.length; i += 50) blocks.push(S.slice(i, i + 50).filter(g => g.acc));
    const step = Math.max(1, Math.floor(S.length / 120)), rating = S.filter((_, i) => (S.length - 1 - i) % step === 0).map(g => g.my), day = g => App.date(g.end);
    const ph = a => [0, 1, 2].map(i => Math.round(this.avg(a.map(g => (g.q?.[2] || g.p)?.[i]).filter(x => x != null)))), pNow = ph(L), pOld = ph(R.slice(100, 1100)), names = ['Moves 1–12', 'Moves 13–30', 'Move 31 on'];
    const by = blocks.map(b => [this.avg(b.map(g => g.q?.[0] || g.acc)), this.avg(b.map(g => g.q?.[1] || g.oa))]);
    const speeds = ['bullet', 'blitz', 'rapid'].filter(t => G.some(g => g.tc === t)), last = S[S.length - 1], top = Math.max(...S.map(g => g.my));
    $('home').innerHTML = `<div class="home">
      <div class="lead"><h1>${lost.length ? `You were winning ${up.length} of your last ${L.length} games, and lost ${lost.length} of them` : `You held every winning position in your last ${L.length} games`}</h1><p>${why}</p>
        <div class="slips">${lost.slice(0, 12).map(tile).join('')}</div>${lost.length > 12 ? '<a class="btn" href="#games" data-thrown>See every game you let slip</a>' : ''}</div>
      <aside class="jobs"><h2>Train now</h2>${jobs.join('')}</aside>
      ${Perf.home()}
      <div class="box wide"><header><h2>Brilliant moves</h2></header>${Brilliant.tally('home')}</div>
      <div class="box"><header><h2>Rating</h2><div class="pills" role="group" aria-label="Speed">${speeds.map(t => `<button type="button" class="pill" data-speed="${t}" aria-pressed="${t === this.speed}">${App.cap(t)}</button>`).join('')}</div></header>
        <p><b class="num">${last.my}</b> now. The highest of these ${S.length} games was ${top}.</p>${Draw.lines([{cls: 'a', v: rating}], {labels: [day(S[0]), day(last)], pad: 20})}</div>
      <div class="box"><header><h2>Accuracy</h2><p class="key"><span class="a">You</span><span class="z">Opponents</span></p></header>
        ${blocks.length > 1 ? `<p>Each point is 50 ${this.speed} games. By the same quick check, the last 50 average <b>${by.at(-1)[0].toFixed(1)}%</b>.</p>${Draw.lines([{cls: 'z', v: by.map(b => b[1])}, {cls: 'a', v: by.map(b => b[0])}], {labels: [day(blocks[0][0]), day(last)], unit: '%', pad: 1})}` : `<p>Play more ${this.speed} games to see a trend.</p>`}</div>
      <div class="box"><header><h2>Where accuracy drops</h2></header><p>Your last 100 games, beside the 1,000 before them. All get the same quick check, so they compare fairly.</p>
        <div class="phases">${names.map((t, i) => `<div><span>${t}</span><i><b style="width:${pNow[i]}%"></b><s style="left:${pOld[i]}%"></s></i><em>${pNow[i]}%</em><small>was ${pOld[i]}%</small></div>`).join('')}</div></div>
    </div>`;
  }
};
