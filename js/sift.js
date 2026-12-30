/* Sorting and filtering for every list of positions, and the links between a position and its whole game. */
const Sift = {
  SORTS: {mix: 'Recent and hard', new: 'Newest first', hard: 'Hardest first', easy: 'Easiest first', strong: 'Strongest opponent', weak: 'Weakest opponent'},
  FILTERS: {
    level: ['Opponent', {'': 'Any opponent', up: 'Rated above me', '0-699': 'Under 700', '700-899': '700 to 899', '900-1099': '900 to 1099', '1100-9999': '1100 and up'}],
    diff: ['Difficulty', {'': 'Any difficulty', '1-2': 'Easy (1–2 stars)', '3-3': 'Medium (3 stars)', '4-5': 'Hard (4–5 stars)'}],
    tc: ['Speed', {'': 'All speeds', bullet: 'Bullet', blitz: 'Blitz', rapid: 'Rapid'}],
    res: ['Result', {'': 'Any result', 0: 'Games I lost', 0.5: 'Games I drew', 1: 'Games I won'}],
    age: ['When', {'': 'Any time', 7: 'Last 7 days', 30: 'Last 30 days', 90: 'Last 90 days'}],
    done: ['Progress', {'': 'Solved or not', no: 'Not solved yet', due: 'Due for review', yes: 'Solved'}]
  },
  open: {},

  state(list) { return ((Store.s.sift ??= {})[list] ??= {sort: 'mix'}); },
  count(list) { const s = this.state(list); return Object.keys(this.FILTERS).filter(k => s[k]).length; },

  mount(id, list, changed, skip = []) {
    const el = $(id), s = this.state(list), opts = (o, v) => Object.entries(o).map(([k, t]) => `<option value="${k}"${String(v || '') === k ? ' selected' : ''}>${t}</option>`).join('');
    const draw = () => {
      const n = this.count(list), open = this.open[list];
      el.innerHTML = `<div class="find"><select data-k="sort" aria-label="Sort by">${opts(this.SORTS, s.sort)}</select><button type="button" data-toggle aria-expanded="${!!open}">Filters${n ? `<b>${n}</b>` : ''}</button></div>`
        + `<div class="sifts"${open ? '' : ' hidden'}>` + Object.entries(this.FILTERS).filter(([k]) => !skip.includes(k)).map(([k, [name, o]]) => `<label>${name}<select data-k="${k}">${opts(o, s[k])}</select></label>`).join('') + `<button type="button" class="more" data-clear${n ? '' : ' disabled'}>Clear filters</button></div>`;
    };
    el.onchange = e => { const k = e.target.dataset.k; if (!k) return; s[k] = e.target.value; Store.save(); draw(); el.querySelector(`[data-k=${k}]`).focus(); changed(); };
    el.onclick = e => {
      if (e.target.closest('[data-toggle]')) { this.open[list] = !this.open[list]; draw(); el.querySelector('[data-toggle]').focus(); }
      else if (e.target.closest('[data-clear]')) { for (const k of Object.keys(this.FILTERS)) delete s[k]; Store.save(); draw(); changed(); }
    };
    draw();
  },

  /* key: how this list names an item in the saved progress */
  apply(list, items, key = p => p.id) {
    const s = this.state(list), now = Date.now(), newest = Review.index.games[0].end, between = (v, r) => { const [a, b] = r.split('-').map(Number); return v >= a && v <= b; };
    const keep = p => {
      const g = Review.row(p.gid), st = Store.peek('t', key(p));
      return (!s.level || (s.level === 'up' ? g && p.op > g.my : between(p.op, s.level))) && (!s.diff || between(p.stars, s.diff)) && (!s.tc || p.tc === s.tc) && (!s.res || String(g?.res) === s.res)
        && (!s.age || p.end > newest - s.age * 86400) && (!s.done || (s.done === 'yes' ? st.box > 0 : s.done === 'no' ? !st.box : st.seen && st.due <= now));
    };
    const d = p => p.diff ?? p.stars * 15, mix = p => (d(p) + 5) * .5 ** ((newest - p.end) / 86400 / 30); // a puzzle loses half its weight every 30 days
    const by = {mix: (a, b) => mix(b) - mix(a), new: (a, b) => b.end - a.end || a.ply - b.ply, hard: (a, b) => d(b) - d(a), easy: (a, b) => d(a) - d(b), strong: (a, b) => b.op - a.op, weak: (a, b) => a.op - b.op};
    return items.filter(keep).sort((a, b) => (by[s.sort] || by.mix)(a, b) || b.end - a.end);
  },

  /* the next one in list order that still needs work */
  next(pool, cur, key = p => p.id, all = false) {
    const i = pool.indexOf(cur), ring = [...pool.slice(i + 1), ...pool.slice(0, i + 1)], now = Date.now();
    return ring.find(p => { const r = Store.peek('t', key(p)); return p !== cur && (all || !r.box || r.due <= now); }) || ring[0];
  },

  stars: p => `<em class="st" aria-label="difficulty ${p.stars} of 5">${'★'.repeat(p.stars)}</em>`,
  result: r => r === 1 ? 'Won' : r ? 'Drew' : 'Lost'
};

/* The game behind a position: how it ended, how well you played, and two ways in. */
const GameCard = {
  html(p, ply = p.ply) {
    const g = Review.row(p.gid); if (!g) return '';
    return `<p><b>You ${this.word(g.res)}</b> in ${Math.ceil(g.n / 2)} moves. ${g.acc ? `Your accuracy <b>${g.acc}%</b>${g.oa ? `, theirs ${g.oa}%` : ''}.` : ''}</p><div class="btns"><button type="button" data-game="${esc(p.gid)}" data-ply="0">Analyse the whole game</button><button type="button" data-game="${esc(p.gid)}" data-ply="${ply}">From this move</button></div>`;
  },
  word: r => r === 1 ? 'won' : r ? 'drew' : 'lost',
  show(id, p, ply) { const el = $(id); el.innerHTML = p?.gid ? this.html(p, ply) : ''; el.hidden = !el.innerHTML; },
  bind(id) { $(id).onclick = e => { const b = e.target.closest('[data-game]'); if (b) { Review.openGame(b.dataset.game, +b.dataset.ply); App.toBoard('r-board'); } }; },

  /* everything the trainer has from one game, in move order */
  moments(gid) {
    const T = Tactics.data, no = p => Math.floor(p.ply / 2) + 1, of = (a, tab, f, k) => a.filter(p => p.gid === gid).map(p => ({p, tab, k, text: `${no(p)}. ${f(p)}`}));
    return [...of(T.brilliants, 'played', p => p.san + '!!', 'brilliant'), ...of(T.mates, 'mates', p => 'missed mate in ' + p.n, 'miss'), ...of(T.puzzles, 'puzzles', p => 'missed ' + (p.kind === 'sac' ? p.motif.toLowerCase() : 'combination'), 'miss'),
      ...of(Endgames.data.mine, 'mine', p => p.goal === 'win' ? 'endgame win let go' : 'endgame draw let go', 'mistake')].sort((a, b) => a.p.ply - b.p.ply);
  },
  linked() { return this.set ??= new Set([...Tactics.data.brilliants, ...Tactics.data.mates, ...Tactics.data.puzzles, ...Endgames.data.mine].map(p => p.gid)); },
  go(m) {
    const mine = m.tab === 'mine', v = mine ? 'endgames' : 'tactics', V = mine ? Endgames : Tactics;
    V.cur ??= m.p; App.show(v); App.tab(v, m.tab); V.open(m.p); App.toBoard(mine ? 'e-board' : 't-board');
  }
};
