/* Every game in one table. Click a column to sort by it, click again to turn it round. */
const Games = {
  rows: [], shown: 0,
  FILTERS: {
    tc: ['Speed', {bullet: 'Bullet', blitz: 'Blitz', rapid: 'Rapid'}],
    res: ['Result', {1: 'Won', 0.5: 'Draw', 0: 'Lost'}],
    what: ['Show', {thrown: 'Winning, then lost', time: 'Lost on time', clean: 'No blunders', br: 'Brilliant move', pz: 'Has a puzzle'}],
    age: ['Played in the last', {7: '7 days', 14: '14 days', 30: '30 days', 90: '90 days'}],
    level: ['Opponent', {up: 'Rated above me', '0-699': 'Under 700', '700-899': '700–899', '900-1099': '900–1099', '1100-9999': '1100+'}],
    acc: ['Your accuracy', {'0-69': 'Under 70%', '70-79': '70–79%', '80-89': '80–89%', '90-100': '90%+'}],
    pf: ['Your performance', {'0-799': 'Under 800', '800-999': '800–999', '1000-1199': '1000–1199', '1200-9999': '1200+'}],
    color: ['Your colour', {w: 'White', b: 'Black'}]
  },
  /* key: [heading, value to sort by, first direction] */
  COLS: {res: ['Result', g => g.res, -1], op: ['Opponent', g => g.op, -1], shape: ['Shape of the game'], acc: ['You', g => g.acc, -1], oa: ['Them', g => g.oa, -1], pf: ['Performance', g => g.pf || 0, -1], gr: ['Game rating', g => g.gr || 0, -1], b: ['Blunders', g => g.b ?? 0, -1], eco: ['Opening', g => g.eco, 1], tc: ['Speed', g => ({bullet: 0, blitz: 1, rapid: 2})[g.tc] ?? 3, 1], n: ['Moves', g => g.n, -1], end: ['Date', g => g.end, -1]},

  init() {
    const el = $('games');
    el.innerHTML = '<div class="stick"></div><div class="cols"><aside class="filt" aria-label="Filters" hidden></aside><div class="out"><div id="g-queue" class="queue" hidden></div><table class="gt"><thead></thead><tbody></tbody></table><p class="empty" hidden>No games match. Remove a filter above, or clear them all.</p><div class="end"></div></div></div>';
    this.top = el.firstChild; [this.filt, this.out] = el.lastChild.children; [, this.table, this.none, this.end] = this.out.children;
    this.top.innerHTML = `<header class="bar"><h1>Games</h1><input id="g-q" type="search" placeholder="Search opponent or opening" aria-label="Search games"><button type="button" id="g-add">Add games</button></header><div id="g-tools"></div>`;
    this.state = Sift.state('games', 'end'); delete this.state.pl; if (!this.COLS[this.state.sort]) { this.state.sort = 'end'; delete this.state.dir; } $('g-q').value = this.state.q || '';
    $('g-q').oninput = e => { this.state.q = e.target.value; Store.save(); this.render(); };
    $('g-add').onclick = () => $('import').showModal();
    Sift.bind(el, () => 'games', only => { if (!$('g-q').value !== !this.state.q) $('g-q').value = this.state.q || ''; this.render(only); });
    this.table.tHead.onclick = e => { const b = e.target.closest('[data-col]'); if (b) this.sort(b.dataset.col); };
    this.table.tBodies[0].onclick = e => { const r = e.target.closest('tr'); if (r && !e.target.closest('a')) App.go('game/' + r.dataset.id); };
    new IntersectionObserver(es => { if (es[0].isIntersecting) this.more(); }, {rootMargin: '600px'}).observe(this.end);
  },

  sort(k) {
    const s = this.state, first = this.COLS[k][2];
    s.dir = s.sort === k ? -(s.dir || first) : first; s.sort = k; Store.save(); this.render();
    this.table.tHead.querySelector(`[data-col=${k}]`)?.focus({preventScroll: true});
  },

  test(g, k, v) {
    if (k === 'acc') return !!g.acc && between(g.acc, v);
    if (k === 'pf') return !!g.pf && between(g.pf, v);
    if (k === 'color') return g.color === v;
    if (k === 'what') return v === 'thrown' ? !!g.up && g.res === 0 : v === 'time' ? g.res === 0 && g.end_by === 'timeout' : v === 'clean' ? g.b === 0 && g.n >= 30 : v === 'br' ? !!g.br : GameCard.linked().has(g.id);
    return Sift.test({[k]: v}, k, g, g);
  },
  /* the games that pass every filter, except the one named in skip */
  pass(skip) {
    const s = this.state, q = (s.q || '').trim().toLowerCase(), ks = Object.keys(this.FILTERS).filter(k => k !== skip && s[k]);
    return Review.index.games.filter(g => ks.every(k => this.test(g, k, s[k])) && (!q || (g.opp + ' ' + g.eco).toLowerCase().includes(q)));
  },
  list() {
    const s = this.state, c = this.COLS[s.sort]?.[1] ? s.sort : 'end', f = this.COLS[c][1], d = s.dir || this.COLS[c][2], none = g => ['acc', 'oa', 'b', 'gr', 'pf'].includes(c) ? (g.b == null ? 2 : c !== 'b' && (!f(g) || g.n < 20) ? 1 : 0) : 0; // a two-move game says nothing about accuracy
    return this.pass().sort((a, b) => none(a) - none(b) || (typeof f(a) === 'string' ? d * f(a).localeCompare(f(b)) : d * (f(a) - f(b))) || b.end - a.end);
  },

  render(onlyBar) {
    const s = this.state, pool = {}, count = (k, v) => (pool[k] ??= this.pass(k)).filter(g => this.test(g, k, v)).length, F = this.FILTERS;
    const quick = k => `<div class="pills" role="group" aria-label="${F[k][0]}">${Object.entries(F[k][1]).map(([v, t]) => Sift.pill(k, v, t, s[k] === v, count(k, v))).join('')}</div>`;
    const rest = Object.fromEntries(Object.entries(F).filter(([k]) => !['tc', 'res'].includes(k))), a = this.rows = this.list(), avg = k => { const v = a.map(g => g[k]).filter(Boolean); return v.length ? Math.round(v.reduce((x, y) => x + y, 0) / v.length) : 0; };
    const score = a.length ? Math.round(100 * a.reduce((x, g) => x + g.res, 0) / a.length) : 0;
    $('g-tools').innerHTML = `<div class="tools">${quick('tc')}${quick('res')}<button type="button" class="pill" data-k="what" data-v="thrown" aria-pressed="${s.what === 'thrown'}">Winning, then lost<small>${count('what', 'thrown')}</small></button>${Sift.toggle('games')}</div>`
      + `<p class="found"><span aria-live="polite"><b>${a.length.toLocaleString('en')}</b> ${a.length === 1 ? 'game' : 'games'}${a.length ? `. You scored <b>${score}%</b> with <b>${avg('acc')}%</b> accuracy, against ${avg('oa')}%.${['acc', 'oa', 'gr', 'pf'].includes(s.sort) ? ' Games under 10 moves come last.' : ''}` : ''}</span>${Sift.chips('games', F)}</p>`;
    Sift.panel(this.filt, this.top, 'games', () => Sift.drawer('games', rest, count)); if (onlyBar) return;
    const on = s.sort, dir = s.dir || this.COLS[on]?.[2];
    this.table.tHead.innerHTML = `<tr>${Object.entries(this.COLS).map(([k, [t, f]]) => `<th class="c-${k}" scope="col"${on === k ? ` aria-sort="${dir > 0 ? 'ascending' : 'descending'}"` : ''}>${f ? `<button type="button" data-col="${k}">${t}<i>${on === k ? (dir > 0 ? '▲' : '▼') : ''}</i></button>` : t}</th>`).join('')}</tr>`;
    this.table.tBodies[0].innerHTML = ''; this.shown = 0; this.none.hidden = a.length > 0; this.more(); if (scrollY > 0) scrollTo({top: 0});
  },
  more() {
    if (this.table.closest('[hidden]') || this.shown >= this.rows.length) return;
    const next = this.rows.slice(this.shown, this.shown + 50); this.shown += next.length;
    this.table.tBodies[0].insertAdjacentHTML('beforeend', next.map(g => this.tr(g)).join(''));
  },
  tr(g) {
    const pc = v => v ? `<b class="pc-${v >= 90 ? 'a' : v >= 80 ? 'b' : v >= 70 ? 'c' : 'd'}">${v}%</b>` : '–';
    return `<tr data-id="${esc(g.id)}"><td class="c-res">${Draw.result(g.res)}</td><td class="c-op"><a href="#game/${esc(g.id)}"><u class="side-${g.color}" title="You had ${g.color === 'w' ? 'White' : 'Black'}"></u>${esc(g.opp)}</a> <span>${esc(g.op)}</span>${g.br ? '<em title="You played a brilliant move">!!</em>' : ''}</td><td class="c-shape">${g.raw && !g.s ? Batch.cell(g) : Draw.shape(g)}</td><td class="c-acc">${pc(g.acc)}</td><td class="c-oa">${g.oa ? g.oa + '%' : '–'}</td><td class="c-pf"><b>${g.pf && (!g.raw || g.s) ? Perf.near(g.pf) : '–'}</b></td><td class="c-gr">${g.gr || '–'}</td><td class="c-b">${g.b ?? '–'}</td><td class="c-eco">${esc(g.eco)}</td><td class="c-tc">${esc(App.cap(g.tc))}</td><td class="c-n">${Math.ceil(g.n / 2)}</td><td class="c-end">${App.date(g.end)}</td></tr>`;
  },
  /* one game changed: redraw its row, and leave the rest of the list where it is */
  update(g) { const r = this.table.querySelector(`tr[data-id="${g.id}"]`); if (r) r.outerHTML = this.tr(g); },
  /* the neighbour of a game in the list as it is sorted now */
  beside(id, d) { if (!this.rows.length) this.rows = this.list(); const i = this.rows.findIndex(g => g.id === id); return i < 0 ? null : this.rows[i + d]; }
};
