/* Page shell: addresses, keyboard, settings, small formatters, start-up. */
const App = {
  view: null, trail: {},
  BOARDS: {green: ['Green', '#ebecd0', '#739552'], blue: ['Blue', '#dfe6ee', '#6f8fb3'], wood: ['Walnut', '#ecd3ab', '#ad7a52'], plum: ['Plum', '#e6deee', '#8a75a8']},
  date(t) { const d = new Date(t * 1000); return d.toLocaleDateString('en', {month: 'short', day: 'numeric', ...(d.getFullYear() !== new Date().getFullYear() ? {year: 'numeric'} : {})}); },
  clock(s) { const m = Math.floor(s / 60), r = s - m * 60; return m + ':' + (s < 20 ? r.toFixed(1).padStart(4, '0') : String(Math.floor(r)).padStart(2, '0')); },
  cap(s) { return s ? s[0].toUpperCase() + s.slice(1) : 'Game'; },
  material(n) { return n >= 9 ? 'a queen or more' : n >= 5 ? 'a rook or more' : n >= 3 ? 'a piece' : 'two pawns or more'; },
  moveList(h) {
    let s = ''; for (let i = 0; i < h.length; i += 2) s += `<li${i + 2 >= h.length ? ' class="now"' : ''}><i>${i / 2 + 1}.</i>${esc(h[i])}${h[i + 1] ? ' ' + esc(h[i + 1]) : ''}</li>`;
    return s || '<li><i>No moves yet</i></li>';
  },

  /* every page, game and puzzle has its own address, so Back works and links can be shared */
  go(to) { if (location.hash === '#' + to) this.route(); else location.hash = to; },
  route() {
    let [page, id, ply] = decodeURIComponent(location.hash.slice(1)).split('/'); page = {'': 'home', analysis: 'games', tactics: 'puzzles'}[page] ?? page;
    const all = Tactics.data, find = (a, id) => a.find(x => x.id === id);
    if (page === 'home') { this.show('home'); Home.render(); }
    else if (page === 'games') { this.show('games'); Games.render(); this.restore(); }
    else if (page === 'puzzles') { this.show('puzzles'); this.puzzles.show(id); this.restore(); }
    else if (page === 'endgames') { this.show('endgames'); this.endgames.show(id); this.restore(); }
    else if (page === 'openings') { this.show('openings'); Openings.render(); }
    else if (page === 'game' && Review.row(id)) { this.show('review'); Review.openGame(id, ply === undefined ? null : +ply || 0); }
    else if (page === 'board') { this.show('review'); if (!Review.G || Review.G.row?.id) Review.empty(); }
    else if (page === 'puzzle') { const P = this.puzzles, from = Object.hasOwn(P.sets, ply || '') ? ply : '', p = [from || P.cur, 'mates', 'puzzles', 'played', 'missed'].map(k => find(P.sets[k].items, id)).find(Boolean); if (!p) return this.go('puzzles'); this.show('puzzle'); Tactics.open(p, from); }
    else if (page === 'lesson' || page === 'endgame') { const l = find(page === 'lesson' ? Endgames.data.lessons : Endgames.data.mine, id); if (!l) return this.go('endgames'); this.show('endgame'); Endgames.open(l); }
    else if (page === 'opening' && find(Openings.data.openings, id)) { this.show('opening'); Openings.choose(id); }
    else this.go('home');
  },
  show(v) {
    if (this.view && this.view !== v) this.trail[this.view] = scrollY;
    this.back = this.view !== v; this.view = v;
    document.querySelectorAll('[data-view]').forEach(s => { s.hidden = s.dataset.view !== v; });
    const tab = {review: 'games', puzzle: 'puzzles', endgame: 'endgames', opening: 'openings'}[v] || v;
    document.querySelectorAll('#tabs a').forEach(a => { if (a.hash === '#' + tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    if (v !== 'opening') Openings.stopClock(); if (v !== 'review') Review.leave();
    if (this.back) scrollTo(0, 0);
  },
  /* coming back to a list: the same place as before */
  restore() {
    const y = this.back && this.trail[this.view]; if (!y) return; const L = this.view === 'games' ? Games : this[this.view];
    for (let i = 0; i < 40 && document.documentElement.scrollHeight < y + innerHeight; i++) L.more(); scrollTo(0, y);
  },

  /* panel tabs inside one page */
  tab(view, name) {
    const s = document.querySelector(`section[data-view=${view}]`);
    s.querySelectorAll('[data-tab]').forEach(b => { b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', b.dataset.tab === name); });
    s.querySelectorAll('[data-pane]').forEach(p => { p.hidden = p.dataset.pane !== name; });
  },

  key(e) {
    if (e.target.closest('input,textarea,select,dialog') || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase(), click = id => { const b = $(id); if (!b.hidden && !b.disabled) { e.preventDefault(); b.click(); } };
    if (this.view === 'review') { const m = {arrowleft: 'r-prev', arrowright: 'r-nextm', home: 'r-first', end: 'r-last', f: 'r-flip', m: 'r-err'}[k]; if (m) click(m); return; }
    const [p, V] = {opening: ['o-', Openings], endgame: ['e-', Endgames], puzzle: ['t-', Tactics]}[this.view] || []; if (!p) return;
    if (k === 'h') click(p + 'hint'); else if (k === 's') click(p + 'show');
    else if ((k === 'enter' || k === 'n') && V.done && !e.target.closest('button,a,summary')) click(p + 'next');
  },

  board(k) { const b = this.BOARDS[k] || this.BOARDS.green; document.documentElement.style.setProperty('--lt', b[1]); document.documentElement.style.setProperty('--dk', b[2]); },
  settings() {
    const tier = Engine.tier || Engine.wanted();
    $('s-tier').innerHTML = Object.entries(Engine.TIERS).map(([k, t]) => `<button type="button" data-tier="${k}" aria-pressed="${k === tier}"${Engine.can(k) ? '' : ' disabled'}><b>${t.name}</b><small>${t.note}</small></button>`).join('');
    $('s-board').innerHTML = Object.entries(this.BOARDS).map(([k, b]) => `<button type="button" data-board="${k}" aria-pressed="${k === (Store.s.board || 'green')}"><i style="background:conic-gradient(${b[2]} 25%,${b[1]} 0 50%,${b[2]} 0 75%,${b[1]} 0) 0 0/50% 50%"></i>${b[0]}</button>`).join('');
    $('s-state').textContent = !Engine.can('strong') ? 'This browser window only allows Standard. Reload the page once; if that does not help, use Chrome, Edge or Firefox.' : Engine.tier ? `Stockfish 19 is running on ${Engine.threads === 1 ? 'one core' : Engine.threads + ' cores'}.` : 'Stockfish starts when you open a game.';
  },
  bindSettings() {
    $('s-open').onclick = () => { this.settings(); $('settings').showModal(); };
    $('s-board').onclick = e => { const b = e.target.closest('[data-board]'); if (b) { Store.s.board = b.dataset.board; Store.save(); this.board(b.dataset.board); this.settings(); } };
    Engine.onLoad = x => { $('s-prog').hidden = x == null; $('s-prog').value = x || 0; if (x != null) $('s-state').textContent = `Downloading the full network: ${Math.round(94 * x)} of 94 MB`; };
    $('s-tier').onclick = async e => {
      const b = e.target.closest('[data-tier]'); if (!b) return; const want = b.dataset.tier;
      document.querySelectorAll('#s-tier button').forEach(x => x.setAttribute('aria-pressed', x === b)); $('s-state').textContent = 'Starting Stockfish…';
      try { await Engine.use(want); this.settings(); if (Engine.tier !== want) $('s-state').textContent = `${Engine.TIERS[want].name} did not start here, so Standard is running instead.`; }
      catch (err) { $('s-state').textContent = 'Stockfish did not start. Reload the page to try again.'; }
      if (this.view === 'review') Review.analyse();
    };
    document.querySelectorAll('dialog').forEach(d => { d.onclick = e => { if (e.target === d) d.close(); }; });
  },

  async boot() {
    Store.load(); this.board(Store.s.board);
    document.querySelectorAll('.tabs').forEach(t => { const v = t.closest('section').dataset.view; t.onclick = e => { const b = e.target.closest('[data-tab]'); if (b) this.tab(v, b.dataset.tab); }; this.tab(v, t.firstElementChild.dataset.tab); });
    try { Review.ready = Review.init(); await Promise.all([Openings.init(), Tactics.init(), Endgames.init(), Review.ready]); Games.init(); Home.init(); }
    catch (e) { $('boot').textContent = 'The training data did not load. Reload the page to try again.'; console.error(e); return; }
    this.puzzles = Tactics.gallery(); this.endgames = Endgames.gallery(); this.bindSettings(); Batch.init();
    $('boot').hidden = true; this.route();
    addEventListener('hashchange', () => this.route()); document.addEventListener('keydown', e => this.key(e));
  }
};
App.boot();
