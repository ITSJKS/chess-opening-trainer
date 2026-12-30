/* Page shell: views, keyboard, small formatters, start-up. */
const App = {
  view: 'analysis',
  date(t) { return new Date(t * 1000).toLocaleDateString('en', {month: 'short', day: 'numeric'}); },
  clock(s) { const m = Math.floor(s / 60), r = s - m * 60; return m + ':' + (s < 20 ? r.toFixed(1).padStart(4, '0') : String(Math.floor(r)).padStart(2, '0')); },
  cap(s) { return s ? s[0].toUpperCase() + s.slice(1) : 'Game'; },
  material(n) { return n >= 9 ? 'a queen or more' : n >= 5 ? 'a rook or more' : n >= 3 ? 'a piece' : 'two pawns or more'; },
  moveList(h) {
    let s = ''; for (let i = 0; i < h.length; i += 2) s += `<li${i + 2 >= h.length ? ' class="now"' : ''}><i>${i / 2 + 1}.</i>${esc(h[i])}${h[i + 1] ? ' ' + esc(h[i + 1]) : ''}</li>`;
    return s || '<li><i>No moves yet</i></li>';
  },
  toBoard(id) { if (innerWidth <= 760) $(id).scrollIntoView({behavior: 'smooth', block: 'start'}); },

  stats() {
    const now = Date.now(), s = Store.s; Store.roll();
    const due = k => Object.values(s[k]).filter(r => r.seen && r.due <= now).length;
    $('st-due').textContent = due('p') + due('t'); $('st-today').textContent = `${s.ok}/${s.n}`;
  },

  show(v, push = true) {
    if (!['openings', 'tactics', 'endgames', 'analysis'].includes(v)) v = 'analysis';
    this.view = v;
    document.querySelectorAll('[data-view]').forEach(s => { s.hidden = s.dataset.view !== v; });
    document.querySelectorAll('#tabs a').forEach(a => { if (a.hash === '#' + v) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    if (push && location.hash !== '#' + v) history.replaceState(null, '', '#' + v);
    if (v !== 'openings') Openings.stopClock();
    if (v === 'endgames' && !Endgames.cur) Endgames.open(Endgames.data.lessons.find(l => !Endgames.known(l)) || Endgames.data.lessons[0]);
    if (v === 'tactics' && !Tactics.cur) Tactics.open(Tactics.pick());
    if (v === 'analysis') { if (!Review.G && !Review.opening) Review.openGame(Review.index.games[0].id, null); } else Engine.cancelLive();
  },

  /* panel tabs inside one view */
  tab(view, name) {
    const s = document.querySelector(`section[data-view=${view}]`);
    s.querySelectorAll('[data-tab]').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === name));
    s.querySelectorAll('[data-pane]').forEach(p => { p.hidden = p.dataset.pane !== name; });
  },

  key(e) {
    if (e.target.closest('input,textarea,select') || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase(), click = id => { const b = $(id); if (!b.hidden && !b.disabled) { e.preventDefault(); b.click(); } };
    if (this.view === 'analysis') { const m = {arrowleft: 'r-prev', arrowright: 'r-nextm', home: 'r-first', end: 'r-last', f: 'r-flip', m: 'r-err'}[k]; if (m) click(m); return; }
    const [p, V] = {openings: ['o-', Openings], endgames: ['e-', Endgames]}[this.view] || ['t-', Tactics];
    if (k === 'h') click(p + 'hint'); else if (k === 's') click(p + 'show');
    else if ((k === 'enter' || k === 'n') && V.done && !e.target.closest('button,a,summary')) click(p + 'next');
  },

  async boot(saved) {
    Store.load();
    document.querySelectorAll('.tabs').forEach(t => { const v = t.closest('section').dataset.view; t.onclick = e => { const b = e.target.closest('[data-tab]'); if (b) this.tab(v, b.dataset.tab); }; this.tab(v, t.firstElementChild.dataset.tab); });
    try { Review.ready = Review.init(); await Promise.all([Openings.init(), Tactics.init(), Endgames.init(), Review.ready]); Review.renderList(); }
    catch (e) { $('boot').textContent = 'The training data did not load. Reload the page to try again.'; console.error(e); return; }
    $('boot').hidden = true;
    Openings.render(); Openings.setMode(Store.s.mode || 'drill'); this.stats();
    if (saved?.line && Openings.byId[saved.line]) Openings.start(Openings.byId[saved.line]);
    if (saved?.puzzle) { const p = Tactics.data.puzzles.find(x => x.id === saved.puzzle); if (p) Tactics.open(p); }
    this.show(saved?.view || location.hash.slice(1), false);
    if (saved?.game && this.view === 'analysis') Review.openGame(saved.game, saved.ply);
    addEventListener('hashchange', () => this.show(location.hash.slice(1), false));
    document.addEventListener('keydown', e => this.key(e));
    setInterval(() => this.stats(), 30000);
    window.claude?.hot?.snapshot?.(() => ({view: this.view, line: Openings.L?.id, puzzle: Tactics.cur?.id, game: Review.G?.row?.id, ply: Review.i}));
  }
};
window.claude?.hot?.ready ? window.claude.hot.ready(d => App.boot(d)) : App.boot(window.claude?.hot?.data);
