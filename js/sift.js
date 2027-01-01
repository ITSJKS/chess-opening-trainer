/* Sorting and filtering: the same buttons, the same rules and the same saved choices for every list. */
const between = (v, r) => { const [a, b] = r.split('-').map(Number); return v >= a && v <= b; };
const Sift = {
  SORTS: {mix: 'Recent and hard', new: 'Newest', hard: 'Hardest', easy: 'Easiest', strong: 'Strongest opponent', weak: 'Weakest opponent'},
  FILTERS: {
    diff: ['Difficulty', {'1-2': 'Easy', '3-3': 'Medium', '4-5': 'Hard'}],
    level: ['Opponent', {up: 'Rated above me', '0-699': 'Under 700', '700-899': '700–899', '900-1099': '900–1099', '1100-9999': '1100+'}],
    tc: ['Speed', {bullet: 'Bullet', blitz: 'Blitz', rapid: 'Rapid'}],
    res: ['Result', {0: 'Lost', 0.5: 'Draw', 1: 'Won'}],
    age: ['Played in the last', {7: '7 days', 14: '14 days', 30: '30 days', 90: '90 days'}],
    done: ['Progress', {no: 'Not solved', due: 'Due for review', yes: 'Solved'}]
  },
  open: {},

  state(list, sort = 'mix') { const s = (Store.s.sift ??= {})[list] ??= {sort}; return s; },
  active(list) { const s = this.state(list); return Object.keys(s).filter(k => k !== 'sort' && k !== 'dir' && k !== 'q' && s[k]); },
  /* choose a value, or choose it again to clear it */
  set(list, k, v) { const s = this.state(list); if (k === 'sort') s.sort = v; else if (s[k] === v || !v) delete s[k]; else s[k] = v; Store.save(); },
  clear(list) { const s = this.state(list); for (const k of this.active(list)) delete s[k]; delete s.q; Store.save(); },

  test(s, k, p, g, key) {
    const v = s[k]; if (!v) return true;
    if (k === 'level') return v === 'up' ? p.op > (g?.my ?? 9999) : between(p.op, v);
    if (k === 'diff') return between(p.stars, v);
    if (k === 'tc') return p.tc === v;
    if (k === 'res') return String(g?.res) === v;
    if (k === 'age') return p.end > Review.index.games[0].end - v * 86400;
    if (k === 'done') { const st = Store.peek('t', key(p)); return v === 'yes' ? st.box > 0 : v === 'no' ? !st.box : !!st.seen && st.due <= Date.now(); }
    return true;
  },
  apply(list, items, {key = p => p.id, group, skip} = {}) {
    const s = this.state(list), ks = Object.keys(this.FILTERS), newest = Review.index.games[0].end;
    const d = p => p.diff ?? p.stars * 15, mix = p => (d(p) + 5) * .5 ** ((newest - p.end) / 86400 / 30); // a puzzle loses half its weight every 30 days
    const by = {mix: (a, b) => mix(b) - mix(a), new: (a, b) => b.end - a.end || a.ply - b.ply, hard: (a, b) => d(b) - d(a), easy: (a, b) => d(a) - d(b), strong: (a, b) => b.op - a.op, weak: (a, b) => a.op - b.op};
    return items.filter(p => { const g = Review.row(p.gid); return (skip === 'group' || !s.group || group(p) === s.group) && ks.every(k => k === skip || this.test(s, k, p, g, key)); })
      .sort((a, b) => (by[s.sort] || by.mix)(a, b) || b.end - a.end);
  },

  pill: (k, v, text, on, n) => `<button type="button" class="pill" data-k="${k}" data-v="${esc(v)}" aria-pressed="${!!on}"${n === 0 && !on ? ' disabled' : ''}>${esc(text)}${n == null ? '' : `<small>${n}</small>`}</button>`,
  sorts(list, sorts) { const s = this.state(list); return `<div class="pills" role="group" aria-label="Sort by"><span>Sort</span>${Object.entries(sorts).map(([v, t]) => this.pill('sort', v, t, s.sort === v)).join('')}</div>`; },
  toggle(list) { const n = this.active(list).length; return `<button type="button" class="tune" data-tune aria-expanded="${!!this.open[list]}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M7 12h10M10 18h4"/></svg>Filters${n ? `<b>${n}</b>` : ''}</button>`; },
  /* defs: {key: [title, {value: text}]}, count(key, value) gives the number beside each button */
  drawer(list, defs, count) {
    const s = this.state(list);
    return `<div class="drawer">${Object.entries(defs).map(([k, [name, o]]) => `<div class="pills" role="group" aria-label="${name}"><span>${name}</span>${Object.entries(o).map(([v, t]) => this.pill(k, v, t, s[k] === v, count(k, v))).join('')}</div>`).join('')}<button type="button" class="go shut" data-tune>Show results</button></div>`;
  },
  /* the filters sit beside the results, so you see each click take effect */
  panel(el, bar, list, html) { el.hidden = !this.open[list]; const y = el.scrollTop; el.innerHTML = el.hidden ? '' : html(); el.scrollTop = y; el.style.setProperty('--under', bar.offsetHeight + 'px'); },
  /* what is switched on now, each with its own ✕ */
  chips(list, defs) {
    const s = this.state(list), on = this.active(list).filter(k => defs[k]); if (!on.length) return '';
    return on.map(k => `<button type="button" class="chip" data-k="${k}" data-v="" aria-label="Remove filter ${esc(defs[k][0])}: ${esc(defs[k][1][s[k]])}">${esc(defs[k][0])}: ${esc(defs[k][1][s[k]] ?? s[k])} ✕</button>`).join('') + '<button type="button" class="chip" data-clear>Clear all</button>';
  },
  /* one click handler for all of the above */
  bind(el, list, changed) {
    el.addEventListener('click', e => {
      const L = list(), b = e.target.closest('[data-k],[data-tune],[data-clear]'); if (!b || !el.contains(b)) return;
      if ('tune' in b.dataset) this.open[L] = !this.open[L]; else if ('clear' in b.dataset) this.clear(L); else this.set(L, b.dataset.k, b.dataset.v);
      const {k, v} = b.dataset; changed('tune' in b.dataset);
      (k && v ? [...el.querySelectorAll(`.pill[data-k="${k}"]`)].find(x => x.dataset.v === v) : el.querySelector('[data-tune]'))?.focus({preventScroll: true});
    });
  }
};

/* A page of positions as cards with mini boards. sets: {id: {name, items, card(p), href(p), group?, plain?}} */
class Gallery {
  constructor(id, title, sets) {
    this.el = $(id); this.title = title; this.sets = sets; this.cur = Object.keys(sets)[0]; this.shown = 0;
    this.el.innerHTML = '<div class="stick"></div><div class="cols"><aside class="filt" aria-label="Filters" hidden></aside><div class="out"><div class="info"></div><div class="grid"></div><div class="end"></div></div></div>';
    this.top = this.el.firstChild; [this.filt, this.out] = this.el.lastChild.children; [this.info, this.grid, this.end] = this.out.children;
    Sift.bind(this.el, () => this.cur, only => { this.render(only); }); this.info.addEventListener('click', e => this.set.click?.(e));
    new IntersectionObserver(es => { if (es[0].isIntersecting) this.more(); }, {rootMargin: '600px'}).observe(this.end);
  }
  get set() { return this.sets[this.cur]; }
  show(id) { if (id === 'brilliants') id = 'played'; if (this.sets[id]) this.cur = id; this.render(); } // brilliants: an older address
  defs() { const g = this.set.group; return {...(g ? {group: [g.name, g.values()]} : {}), ...Sift.FILTERS}; }
  opts(skip) { return {key: this.set.key, group: this.set.group?.of, skip}; }
  list(id = this.cur) { const was = this.cur; this.cur = id; const s = this.set; if (!s.plain) Sift.state(id, s.sort); const r = s.plain ? s.items : Sift.apply(id, s.items, this.opts()); this.cur = was; return r; }

  /* onlyBar: the filters were just opened or closed, so leave the cards alone */
  render(onlyBar) {
    const s = this.set, L = this.cur, a = this.list();
    const seg = `<div class="seg" role="group" aria-label="${this.title}">${Object.entries(this.sets).map(([k, x]) => `<a href="#${this.el.id}/${k}"${k === L ? ' aria-current="true"' : ''}>${esc(x.name)}<small>${x.items.length}</small></a>`).join('')}</div>`;
    const go = a.length ? `<a class="go" href="${s.href(s.plain ? s.next() : s.train ? Train.pick(a) : Sift.next(a, null, s.key, s.all) || a[0])}">${esc(s.go || 'Start training')}</a>` : '';
    let draw, h = `<header class="bar"><h1>${this.title}</h1>${seg}${go}</header>`;
    if (!s.plain) {
      const defs = this.defs(), pool = {}, count = (k, v) => { pool[k] ??= Sift.apply(L, s.items, this.opts(k)); const t = {[k]: v}; return pool[k].filter(p => k === 'group' ? s.group.of(p) === v : Sift.test(t, k, p, Review.row(p.gid), s.key || (p => p.id))).length; };
      h += `<div class="tools">${Sift.sorts(L, Sift.SORTS)}${Sift.toggle(L)}</div><p class="found"><span aria-live="polite"><b>${a.length}</b> of ${s.items.length}${s.note ? '. ' + s.note(a) : ''}</span>${Sift.chips(L, defs)}</p>`; draw = () => Sift.drawer(L, defs, count);
    }
    this.top.innerHTML = h; if (draw) Sift.panel(this.filt, this.top, L, draw); else this.filt.hidden = true; if (onlyBar) return;
    this.info.innerHTML = s.info?.(a) || ''; this.rows = a; this.shown = 0; this.grid.innerHTML = '';
    this.grid.classList.toggle('grouped', !!s.plain);
    if (s.plain) { this.grid.innerHTML = s.plain(); return; }
    if (!a.length) this.grid.innerHTML = '<p class="empty">Nothing matches these filters. Remove one above, or clear them all.</p>';
    this.more(); if (scrollY > 0) scrollTo({top: 0});
  }
  more() {
    if (this.el.closest('[hidden]') || !this.rows || this.set.plain || this.shown >= this.rows.length) return;
    const next = this.rows.slice(this.shown, this.shown + 30); this.shown += next.length;
    this.grid.insertAdjacentHTML('beforeend', next.map(p => this.card(p)).join(''));
  }
  card(p) {
    const s = this.set, r = Store.peek('t', s.key ? s.key(p) : p.id), g = Review.row(p.gid), [title, small] = s.card(p);
    const mark = r.box > 0 ? '<u class="done" title="Solved">✓</u>' : r.seen ? '<u class="again" title="Try again">↻</u>' : '';
    return `<a class="pos" href="${s.href(p)}">${Draw.mini(p.fen, p.fen.split(' ')[1] === 'b', p.last)}${mark}<b>${esc(title)}</b>${p.stars ? Draw.stars(p.stars) : ''}<small>${s.train ? `Rated ${Train.of(p)}, ` : ''}${small ? esc(small) : `${esc(p.opp)} (${esc(p.op)})`}</small>${g ? `<small>${Draw.result(g.res)} ${App.date(p.end)}</small>` : ''}</a>`;
  }
}

/* the next one in list order that still needs work */
Sift.next = (pool, cur, key = p => p.id, all = false) => {
  const i = pool.indexOf(cur), ring = [...pool.slice(i + 1), ...pool.slice(0, i + 1)], now = Date.now();
  return ring.find(p => { const r = Store.peek('t', key(p)); return p !== cur && (all || !r.box || r.due <= now); }) || ring[0];
};

/* The game behind a position: how it went, and two ways in. */
const GameCard = {
  html(p, ply = p.ply) {
    const g = Review.row(p.gid); if (!g) return '';
    return `<h3>The game it came from</h3><a class="gcard" href="#game/${esc(p.gid)}">${Draw.result(g.res)}<span><b>${esc(g.opp)}</b> (${esc(g.op)})<small>${App.cap(g.tc)}, ${App.date(g.end)}, ${Math.ceil(g.n / 2)} moves</small></span>${Draw.shape(g)}<span class="acc"><b>${g.acc || '–'}%</b><small>you</small></span><span class="acc"><b>${g.oa || '–'}%</b><small>them</small></span></a>`
      + `<div class="btns"><a class="btn" href="#game/${esc(p.gid)}">Review the whole game</a><a class="btn" href="#game/${esc(p.gid)}/${ply}">Open at this move</a></div>`;
  },
  word: r => r === 1 ? 'won' : r ? 'drew' : 'lost',
  show(id, p, ply) { const el = $(id); el.innerHTML = p?.gid ? this.html(p, ply) : ''; el.hidden = !el.innerHTML; },

  /* everything the site has from one game, in move order */
  moments(gid) {
    const T = Tactics.data, no = p => Math.floor(p.ply / 2) + 1, of = (a, to, f, k) => a.filter(p => p.gid === gid).map(p => ({p, k, href: `#${to}/${p.id}`, no: no(p), text: f(p)}));
    return [...of(Brilliant.list('played'), 'puzzle', p => 'You played ' + p.san + '!!', 'brilliant'), ...of(Brilliant.list('missed'), 'puzzle', () => 'You missed a brilliant move', 'miss'), ...of(T.mates, 'puzzle', p => 'You missed mate in ' + p.n, 'miss'), ...of(T.puzzles, 'puzzle', () => 'You missed a combination', 'miss'),
      ...of(Endgames.data.mine, 'endgame', p => p.goal === 'win' ? 'You let a won endgame go' : 'You let a drawn endgame go', 'mistake')].sort((a, b) => a.p.ply - b.p.ply);
  },
  linked() { const n = Brilliant.list('played').length + Brilliant.list('missed').length; if (n === this.n) return this.has; this.n = n; return this.has = new Set([...Brilliant.list('played'), ...Brilliant.list('missed'), ...Tactics.data.mates, ...Tactics.data.puzzles, ...Endgames.data.mine].map(p => p.gid)); }
};
