/* Tactics view: combinations and mates you missed, as puzzles, and the brilliant moves you played. */
const Tactics = {
  data: null, cur: null, g: new Chess(), step: 0, busy: false, done: false, miss: 0, helped: false, filter: 'all', tech: 'all', set: 'puzzles', show: false, token: 0,

  async init() {
    const [a, b] = await Promise.all(['tactics', 'mates'].map(async f => (await fetch(`data/${f}.json`)).json())); this.data = {...a, ...b}; await Review.ready;
    this.recent = Math.max(...a.puzzles.concat(b.mates).map(p => p.end)) - 8 * 86400; // the "since" filter: your last eight days
    this.board = new Board($('t-board'), m => this.played(m));
    $('t-hint').onclick = () => this.hintMove(); $('t-show').onclick = () => this.solve();
    $('t-next').onclick = () => this.next();
    GameCard.bind('t-game');
    const sift = (id, set, draw, skip) => Sift.mount(id, set, () => { this.set = set; this[draw](); this.first(); }, skip);
    sift('t-sift', 'puzzles', 'renderList'); sift('t-msift', 'mates', 'renderMates'); sift('t-bsift', 'brilliants', 'renderPlayed', ['done']);
    $('t-motifs').onclick = e => { const b = e.target.closest('[data-theme]'); if (b) { this.filter = b.dataset.theme; this.set = 'puzzles'; this.renderList(); this.first(); } };
    $('t-techs').onclick = e => { const b = e.target.closest('[data-tech]'); if (b) { this.tech = b.dataset.tech; this.set = 'mates'; this.renderMates(); this.first(); } };
    $('t-demo').onclick = () => { this.demo(this.data.techs.find(t => t.id === this.tech)); App.toBoard('t-board'); };
    document.querySelector('[data-view=tactics] .tabs').addEventListener('click', e => {
      const t = {puzzles: 'puzzles', mates: 'mates', played: 'brilliants'}[e.target.closest('[data-tab]')?.dataset.tab];
      if (t && t !== this.set) { this.set = t; this.open(this.pick()); }
    });
    const list = (id, rows) => { $(id).onclick = e => { const b = e.target.closest('[data-id]'); if (b) { this.open(this.data[rows].find(p => p.id === b.dataset.id)); App.toBoard('t-board'); } }; };
    list('t-list', 'puzzles'); list('t-played', 'brilliants'); list('t-mates', 'mates');
    $('t-lesson').textContent = `You have played ${this.data.total} winning sacrifices in your ${Review.index ? Review.index.games.length.toLocaleString('en') + ' ' : ''}games, each checked by Stockfish. Choose one to replay it.`;
    this.renderList(); this.renderMates(); this.renderPlayed();
  },

  fits(p, key, f) { return f === 'all' || (f === 'new' ? p.end > this.recent : key === f); },
  sifted(set) { return Sift.apply(set, this.data[set]); },
  pool() {
    const a = this.sifted(this.set);
    return this.set === 'brilliants' ? a : this.set === 'mates' ? a.filter(p => this.fits(p, p.tech, this.tech)) : a.filter(p => this.fits(p, p.theme, this.filter));
  },
  pick() { return Sift.next(this.pool(), this.cur, undefined, this.set === 'brilliants'); },
  next() { this.open(this.pick()); },
  first() { this.cur = null; this.open(this.pick()); }, // after a new order or filter, start at the top

  say(t, cls) { $('t-msg').textContent = t; $('t-msg').className = cls || ''; },
  icon(k) { const u = $('t-ico'); u.textContent = k ? GRADES[k].s : ''; u.style.background = k ? GRADES[k].c : ''; },

  open(p) {
    this.token++; this.cur = p; $('t-next').classList.remove('go'); $('t-after').hidden = true;
    GameCard.show('t-game', p, p && p.ply + (p.san ? 1 : 0));
    if (!p) { this.icon(null); $('t-name').textContent = 'Nothing matches'; this.say('Change or clear your filters.'); this.g = new Chess('8/8/8/8/8/8/8/8 w - - 0 1'); this.done = true; this.last = this.badge = this.arrow = this.hint = null; $('t-hint').hidden = $('t-show').hidden = true; $('t-top').innerHTML = $('t-bot').innerHTML = ''; return this.draw(); }
    this.show = !!p.san; this.set = p.san ? 'brilliants' : p.tech ? 'mates' : 'puzzles';
    Object.assign(this, {g: new Chess(p.before || p.fen), step: 0, busy: false, done: false, miss: 0, helped: false, arrow: null, hint: null, last: null, badge: null});
    this.me = p.fen.split(' ')[1]; $('t-hint').hidden = $('t-show').hidden = this.show;
    const me = `<b>${esc(Review.index.user)}</b><time>${p.clk != null ? App.clock(p.clk) : ''}</time>`;
    $('t-top').innerHTML = `<b>${esc(p.opp)}</b><span>(${esc(p.op)})</span>`; $('t-bot').innerHTML = me;
    document.querySelectorAll('#t-list button,#t-mates button,#t-played button').forEach(b => b.classList.toggle('cur', b.dataset.id === p.id));
    this.draw();
    if (this.show) return this.replay();
    this.icon(null); $('t-name').textContent = (this.me === 'w' ? 'White' : 'Black') + ' to move';
    this.say(p.tech ? `You missed mate in ${p.n} here. Find it.` : p.mate > 0 ? 'There is a forced mate.' : 'Find the winning move you missed.');
    if (p.before) {
      this.busy = true; const tok = this.token;
      setTimeout(() => { if (tok !== this.token) return; this.push(p.last); this.busy = false; this.draw(); }, 450);
    }
  },

  push(u) { const m = this.g.move(uciMove(u)); this.last = m && [m.from, m.to]; return m; },

  /* the bare pattern of a mating technique */
  demo(t) {
    if (!t?.demo) return; const tok = ++this.token, [fen, u] = t.demo; this.cur = null;
    Object.assign(this, {g: new Chess(fen), me: 'w', show: true, busy: true, done: true, arrow: null, hint: null, last: null, badge: null});
    $('t-top').innerHTML = $('t-bot').innerHTML = ''; $('t-hint').hidden = $('t-show').hidden = $('t-game').hidden = $('t-after').hidden = true;
    this.icon(null); $('t-name').textContent = t.name; this.say('The pattern on its own.'); this.draw();
    setTimeout(() => { if (tok !== this.token) return; const m = this.push(u); this.badge = {sq: m.to, k: 'best'}; this.icon('best'); this.say(m.san + ' is mate. Now find it in your own games.', 'ok'); $('t-next').classList.add('go'); this.draw(); }, 1000);
  },

  /* show one of your own brilliant moves, then how it works */
  async replay() {
    const p = this.cur, tok = this.token, live = async ms => { await wait(ms); return tok === this.token; }; this.busy = true;
    $('t-name').textContent = p.san + '!!'; this.icon('brilliant');
    this.say(`${App.cap(p.tc)} game against ${p.opp}, ${App.date(p.end)}. You ${p.res === 1 ? 'won' : p.res ? 'drew' : 'lost'}.`);
    $('t-sol').textContent = sanLine(p.fen, p.sol, 9); $('t-why').textContent = p.text; $('t-after').hidden = false;
    if (p.before) { if (!await live(450)) return; this.push(p.last); this.draw(); }
    if (!await live(800)) return;
    this.push(p.sol[0]); this.badge = {sq: p.sol[0].slice(2, 4), k: 'brilliant'}; this.draw();
    for (const u of p.sol.slice(1)) { if (!await live(1100)) return; this.badge = null; this.push(u); this.draw(); }
    this.done = true; $('t-next').classList.add('go');
  },

  played(mv) {
    if (this.busy || this.done) return;
    const want = this.cur.sol[this.step], prev = this.last, m = this.g.move({...mv, promotion: want[4] || mv.promotion}); if (!m) return;
    const uci = m.from + m.to + (m.promotion || '');
    if (uci === want || this.g.in_checkmate()) {
      const first = !this.step; this.last = [m.from, m.to]; this.arrow = this.hint = null; this.step++;
      this.badge = {sq: m.to, k: first && this.cur.kind === 'sac' ? 'brilliant' : 'best'};
      if (this.step >= this.cur.sol.length || this.g.in_checkmate()) return this.finish();
      this.busy = true; this.icon(this.badge.k); this.say(first && this.cur.kind === 'sac' ? 'Brilliant! Now finish it.' : 'Yes. Keep going.', 'ok'); this.draw(); const tok = this.token;
      setTimeout(() => { if (tok !== this.token) return; this.badge = null; this.push(this.cur.sol[this.step++]); this.busy = false; this.draw(); }, 700);
      return;
    }
    if (this.cur.alts?.[this.step / 2]?.includes(uci)) { // a different mate, just as fast
      this.g.undo(); this.say(`${m.san} mates just as fast. Try the other way too.`, 'ok'); return this.draw();
    }
    this.miss++; this.busy = true; this.last = [m.from, m.to]; this.flash = [m.to, 'f-bad']; this.icon('miss');
    this.say(uci === this.cur.played ? `${m.san} is what you played in the game. There is better.` : `${m.san} isn't it. Try again.`, 'bad'); this.draw();
    const tok = this.token;
    setTimeout(() => { if (tok !== this.token) return; this.g.undo(); this.last = prev; this.busy = false; this.draw(); }, 800);
  },

  expected() { const u = this.cur.sol[this.step]; return {from: u.slice(0, 2), to: u.slice(2, 4)}; },
  hintMove() {
    if (this.busy || this.done || !this.cur) return; this.helped = true;
    if (this.hint) this.arrow = this.expected(); else { this.hint = this.expected().from; this.say((this.cur.tech ? this.techOf(this.cur).name : this.cur.motif) + '. Use the highlighted piece.'); }
    this.draw();
  },
  async solve() {
    if (this.busy || this.done || !this.cur) return; this.helped = true; this.busy = true; const tok = this.token;
    while (this.step < this.cur.sol.length) {
      const first = !this.step; this.push(this.cur.sol[this.step++]); this.hint = this.arrow = null;
      this.badge = first && this.cur.kind === 'sac' ? {sq: this.last[1], k: 'brilliant'} : null; this.draw();
      await wait(900); if (tok !== this.token) return;
    }
    this.busy = false; this.finish();
  },

  finish() {
    this.done = true; const p = this.cur, perfect = !this.miss && !this.helped;
    const w = Store.when(Store.grade('t', p.id, perfect));
    this.icon(p.kind === 'sac' ? 'brilliant' : 'best'); $('t-name').textContent = p.motif;
    this.say(perfect ? `Solved. It comes back ${w}.` : 'Solved with help. It comes back soon.', perfect ? 'ok' : '');
    const m = new Chess(p.fen).move(uciMove(p.played));
    $('t-sol').textContent = sanLine(p.fen, p.line || p.sol, 9);
    if (p.tech) { const t = this.techOf(p); $('t-why').textContent = `${t.name}. ${t.how} In the game you played ${m ? m.san : p.played} and ${p.res === 1 ? 'still won' : p.res ? 'only drew' : 'lost'}.`; }
    else $('t-why').textContent = (p.mate > 0 ? 'It forces mate. ' : p.kind !== 'sac' && p.gain < 90 ? `It wins ${App.material(p.gain)}. ` : '') + `In the game you played ${m ? m.san : p.played}, and your winning chances fell by ${Math.round(p.loss)} points.`;
    $('t-after').hidden = false; $('t-next').classList.add('go'); this.draw(); App.stats(); this.renderList(); this.renderMates();
  },

  draw() {
    this.board.show(this.g, this.me === 'b', {last: this.last, badge: this.badge, arrows: this.arrow ? [this.arrow] : [], hint: this.hint, flash: this.flash, can: this.show || this.busy || this.done ? null : this.me});
    this.flash = null;
  },

  chips(list, on, attr) {
    return list.map(([k, name, c]) => `<button type="button" ${attr}="${esc(k)}" aria-pressed="${on === k}">${esc(name)}<span>${c}</span></button>`).join('');
  },
  solved(ps) { return `${ps.filter(p => Store.peek('t', p.id).box > 0).length} of ${ps.length} solved.`; },
  renderList() {
    const all = this.sifted('puzzles'), n = {}; for (const p of this.data.puzzles) n[p.theme] = 0; for (const p of all) n[p.theme]++;
    const chips = [['all', 'All', all.length], ['new', 'Since ' + App.date(this.recent), all.filter(p => p.end > this.recent).length], ...Object.entries(n).sort((a, b) => (b[0] === 'Sacrifices') - (a[0] === 'Sacrifices') || b[1] - a[1]).map(([k, c]) => [k, k, c])];
    $('t-motifs').innerHTML = this.chips(chips, this.filter, 'data-theme');
    const ps = all.filter(p => this.fits(p, p.theme, this.filter));
    $('t-count').textContent = this.solved(ps) + ' You had at least 20 seconds left in every one.';
    $('t-list').innerHTML = ps.map(p => this.row(p, `vs ${p.opp} (${p.op})`, '')).join('');
  },
  row(p, title, small) {
    const r = Store.peek('t', p.id), ok = r.box > 0, g = Review.row(p.gid);
    return `<button type="button" data-id="${p.id}" class="${p === this.cur ? 'cur' : ''}"><u style="background:${ok ? GRADES.best.c : r.seen ? GRADES.mistake.c : '#5a554e'}">${ok ? '✓' : r.seen ? '↻' : '?'}</u><b>${esc(title)}</b>${Sift.stars(p)}<small>${esc(small)}${g ? Sift.result(g.res) + ' · ' : ''}${App.cap(p.tc)} · ${App.date(p.end)}</small></button>`;
  },
  techOf(p) { return this.data.techs.find(t => t.id === p.tech); },
  renderMates() {
    const all = this.sifted('mates'), ps = all.filter(p => this.fits(p, p.tech, this.tech)), t = this.data.techs.find(t => t.id === this.tech);
    const chips = [['all', 'All', all.length], ['new', 'Since ' + App.date(this.recent), all.filter(p => p.end > this.recent).length], ...this.data.techs.map(t => [t.id, t.name, all.filter(p => p.tech === t.id).length])];
    $('t-techs').innerHTML = this.chips(chips, this.tech, 'data-tech');
    $('t-tech').hidden = !t; if (t) { $('t-tn').textContent = t.name; $('t-ts').textContent = t.spot; $('t-th').textContent = t.how; $('t-demo').hidden = !t.demo; }
    $('t-mcount').textContent = this.solved(ps) + (t ? '' : ' Choose a technique to learn how it works.');
    $('t-mates').innerHTML = ps.map(p => this.row(p, `Mate in ${p.n}${t ? '' : ' · ' + this.techOf(p).name.toLowerCase()}`, `vs ${p.opp} (${p.op}) · `)).join('');
  },
  renderPlayed() {
    $('t-played').innerHTML = this.sifted('brilliants').map(p => `<button type="button" data-id="${p.id}" class="${p === this.cur ? 'cur' : ''}"><u style="background:${GRADES.brilliant.c}">!!</u><b>${esc(p.san)} · ${esc(p.motif.toLowerCase())}</b>${Sift.stars(p)}<small>vs ${esc(p.opp)} (${esc(p.op)}) · ${Sift.result(p.res)} · ${App.cap(p.tc)} · ${App.date(p.end)}</small></button>`).join('') || '<p class="help">Nothing matches.</p>';
  }
};
