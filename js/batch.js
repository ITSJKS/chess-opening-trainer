/* Reviews many games in the background: several Stockfish engines side by side, one game each.
   The waiting list is kept in this browser, so it carries on after a reload, and only one tab works on it. */
const Batch = {
  KEY: 'queue-reviews', QUICK: 4e4, // the same quick check the older games had, so trends stay comparable
  s: {ids: [], total: 0, paused: false}, now: new Map(), team: [], tries: {}, on: false, mine: false, note: '', speed: [],

  init() {
    this.read();
    $('r-auto').checked = Store.s.auto !== false; $('r-auto').onchange = e => { Store.s.auto = e.target.checked; Store.save(); };
    $('g-queue').onclick = e => { const b = e.target.closest('[data-q]'); if (b) this[b.dataset.q](); };
    addEventListener('storage', e => { // another tab added games, finished one, paused...
      if (e.key === 'games-added') { Review.loadAdded(); if (App.view === 'games') Games.render(); }
      else if (e.key === this.KEY) { this.read(); if (this.s.paused) this.halt(); else this.start(); this.paint(); }
      else if (e.key?.startsWith('review-')) { const row = Review.row(e.key.slice(7)), d = row && Review.saved(row.id); if (d) { Review.credits(row, d); this.show(row); } }
    });
    this.paint(); setTimeout(() => { const old = this.missing().filter(g => Review.stale.has(g.id)); if (old.length && !this.s.paused) this.add(old.map(g => g.id)); else this.start(); Perf.backfill(); }, 1500); // let the page settle first
  },
  read() { try { const s = JSON.parse(localStorage.getItem(this.KEY)); if (Array.isArray(s?.ids)) this.s = {ids: s.ids, total: +s.total || s.ids.length, paused: !!s.paused}; } catch (e) { /* storage blocked */ }
    const old = this.s.ids.filter(id => { const g = Review.row(id); return g && !g.raw; }); // they came with the site meanwhile, already reviewed
    if (old.length) { this.s.ids = this.s.ids.filter(id => !old.includes(id)); this.s.total = this.s.ids.length ? this.s.total - old.length : 0; this.write(); }
  },
  write() { try { localStorage.setItem(this.KEY, JSON.stringify(this.s)); } catch (e) { /* storage blocked: the list lives as long as the page */ } },
  has(id) { return !!id && this.s.ids.includes(id); },
  missing() { return Review.index.games.filter(g => g.raw && !g.s); },

  add(ids) {
    const s = this.s, more = ids.filter(id => !s.ids.includes(id)); if (!s.ids.length) s.total = 0;
    s.ids.push(...more); s.total += more.length; s.paused = false; this.note = ''; this.write(); this.start(); this.paint();
  },
  all() { this.add(this.missing().map(g => g.id)); this.cells(); },
  pause() { this.s.paused = true; this.write(); this.halt(); },
  resume() { this.s.paused = false; this.note = ''; this.write(); this.start(); this.paint(); },
  ok() { this.s.total = 0; this.write(); this.paint(); },
  halt() { for (const t of this.team) t.eng.stop(); this.now.clear(); this.paint(); this.cells(); },
  /* a half-reviewed game is kept too, so nothing is done twice */
  part(id, n) { try { const p = JSON.parse(localStorage.getItem('part-' + id)); return p?.v === Review.V && p.nodes === this.nodes && p.quick.evals.length === n + 1 && p.deep.k <= n ? p : null; } catch (e) { return null; } },
  save(id, p) { try { localStorage.setItem('part-' + id, JSON.stringify(p)); } catch (e) { /* no room: it would start this game again */ } },
  drop(id) { try { localStorage.removeItem('part-' + id); } catch (e) { /* storage blocked */ } this.s.ids = this.s.ids.filter(x => x !== id); this.now.delete(id); this.write(); },

  async start() {
    if (this.on) { if (this.mine) this.hire(); return; }
    if (!this.s.ids.length || this.s.paused) return;
    this.on = true; this.paint();
    try { if (navigator.locks) await navigator.locks.request('chess-lab-reviews', () => this.work()); else await this.work(); }
    finally { this.on = this.mine = false; Engine.spare = 0; this.now.clear(); this.paint(); this.cells(); if (App.view === 'home') Home.render(); }
    if (this.s.ids.length && !this.s.paused) this.start(); // added at the very last moment
  },
  async work() {
    this.read(); this.mine = true; this.speed = [Date.now()];
    const want = Store.s.tier || 'strong', cores = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) >> 1)); // half the computer at most
    this.nodes = Engine.TIERS[want].review; this.full = want === 'max' && Engine.can('max'); this.size = this.full ? 1 : cores; Engine.spare = cores; this.each = cores;
    for (;;) { this.hire(); this.paint(); if (!this.team.length) return; await Promise.race(this.team.map(t => t.job)); }
  },
  next() { return this.s.paused ? null : this.s.ids.find(id => !this.now.has(id)); },
  hire() {
    while (this.team.length < this.size && this.next()) {
      const t = {eng: this.full ? Engine.twin('max', this.each) : Engine.twin('standard', 1)};
      this.team.push(t); t.job = this.shift(t).finally(() => { t.eng.stop(); this.team = this.team.filter(x => x !== t); });
    }
  },
  async shift(t) { for (let id; (id = this.next());) await this.one(t.eng, id); },

  /* paused, or the engine stopped by itself: try once more, then leave the game out */
  broke(id) { if (!this.s.paused && (this.tries[id] = (this.tries[id] || 0) + 1) > 1) { this.note = 'Some games could not be reviewed.'; this.drop(id); } this.now.delete(id); },
  async one(eng, id) {
    const at = {k: 0}; this.now.set(id, at); let row = Review.row(id); if (!row) { Review.loadAdded(); row = Review.row(id); }
    if (!row?.raw || row.s) return this.drop(id);
    try {
      const b = new Chess(), moves = row.raw.moves, fens = [b.fen(), ...moves.map(u => (b.move(uciMove(u)), b.fen()))], n = moves.length;
      const facts = a => { const best = moves.map((m, i) => a.best[i] || m), g = {moves, fens, evals: a.evals, best, depth: a.depth}; g.grades = gradeGame(g); return g; };
      const old = this.part(id, n), quick = old?.quick || await Review.search(eng, fens, this.QUICK); let k0 = null;
      const deep = quick && await Review.search(eng, fens, this.nodes, (k, p) => { if (k0 != null) this.speed = [...this.speed.slice(-40), Date.now()]; k0 = k; at.k = (n - k) / (n + 1); this.save(id, {v: Review.V, quick, deep: p, nodes: this.nodes}); this.tick(row); }, old?.deep);
      if (!deep) return this.broke(id);
      const g = {...facts(deep), clocks: row.raw.clocks}; g.x = await Brilliant.find(eng, row, g); if (!g.x) return this.broke(id);
      const q = facts(quick), f = gameFacts(q.evals, q.grades, row.color, row.res); Object.assign(g, Perf.stats(q, row));
      if (!Review.keep(row, g, [f.acc, f.oa, f.p])) this.note = 'This browser has no room left, so new reviews are gone when you close the page.';
      this.drop(id); this.show(row); this.paint();
    } catch (e) {
      console.warn('review of ' + id + ' failed', e);
      if (!eng.tier) { this.note = 'Stockfish did not start in this browser. Reload the page to try again.'; this.now.delete(id); this.s.paused = true; }
      else { this.note = 'Some games could not be reviewed.'; this.drop(id); }
    }
  },

  /* ---- what you see ---- */
  show(row) { Games.update(row); Review.arrived(row); },
  cells() { document.querySelectorAll('#games .todo').forEach(x => { const g = Review.row(x.dataset.id); if (g) x.outerHTML = this.cell(g); }); },
  cell(g) {
    const p = this.now.get(g.id);
    return `<span class="todo" data-id="${esc(g.id)}">${p && !this.s.paused ? `<i><b style="width:${Math.round(100 * p.k)}%"></b></i>Reviewing` : this.has(g.id) ? (this.s.paused ? 'Paused' : 'Waiting') : 'Not reviewed yet'}</span>`;
  },
  tick(row) {
    const t = Date.now(); if (t - (this.last || 0) > 700) { this.last = t; this.paint(); }
    if (App.view === 'games') { const x = document.querySelector(`#games .todo[data-id="${row.id}"]`); if (x) x.outerHTML = this.cell(row); }
  },
  left() {
    const n = this.s.ids.reduce((a, id) => a + (1 - (this.now.get(id)?.k || 0)) * ((Review.row(id)?.n || 60) + 1), 0), v = this.speed; if (v.length < 25) return ''; // judged by the last 40 moves, because browsers slow down when you switch tabs
    const m = n * (Date.now() - v[0]) / (v.length - 1) / 6e4; return m < 1 ? ', less than a minute left' : m < 90 ? `, about ${Math.round(m)} ${Math.round(m) === 1 ? 'minute' : 'minutes'} left` : `, about ${Math.round(m / 60)} hours left`;
  },
  paint() {
    const {ids, total, paused} = this.s, n = ids.length, done = total - n, miss = this.missing().filter(g => !ids.includes(g.id)).length, games = k => k === 1 ? '1 game' : k + ' games', el = $('g-queue'), note = this.note ? ` ${this.note}` : ''; let h = '';
    const bar = (b, t, btn) => `<div><b>${b}</b><span>${t}${note}</span></div>${n ? `<progress max="${total}" value="${done + ids.reduce((a, id) => a + (this.now.get(id)?.k || 0), 0)}" aria-label="Games reviewed"></progress>` : ''}${btn}`;
    if (n && paused) h = bar('Review paused', `${done} of ${total} done.`, '<button type="button" class="btn" data-q="resume">Continue</button>');
    else if (n && this.on && !this.mine) h = bar(`Reviewing ${games(total)}`, `${done} done. Another open tab of this site is doing the work. Close that tab to carry on here.`, '');
    else if (n) h = bar(`Reviewing ${games(total)}`, `${done} done${this.left()}. Keep this page open. It is fastest in front, because browsers slow down hidden tabs.`, '<button type="button" class="btn" data-q="pause">Pause</button>');
    else if (miss) h = bar(`${games(miss)} not reviewed yet`, 'Stockfish can grade them in the background.', `<button type="button" class="go" data-q="all">Review ${miss === 1 ? 'it' : 'all ' + miss}</button>`);
    else if (total) h = bar(total === 1 ? 'Your new game is reviewed' : `All ${total} new games are reviewed`, 'Open any of them to see its report.', '<button type="button" class="btn" data-q="ok">OK</button>');
    el.hidden = !h; if (el.innerHTML !== h) { const k = el.contains(document.activeElement) && document.activeElement.dataset.q; el.innerHTML = h; if (k) el.querySelector('button')?.focus({preventScroll: true}); }
    const tag = $('q-n'); tag.hidden = !n; tag.textContent = n; tag.title = `${n} ${n === 1 ? 'game' : 'games'} left to review`;
  }
};
